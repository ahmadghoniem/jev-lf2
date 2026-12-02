/**
 * Training export: takes the moments of score-r4.mjs's scored.jsonl, rebuilds each ask with TODAY's harness code (the
 * student's shown copy, exactly as play sends it), and writes rows in train_r4.py's format with an outcome target.
 *
 *   cd C:/LF2-Remastered/jev-harness && node ../neon-plan/export-r4.mjs --split <split.json> --out <data dir>
 *
 * Labels (the touch-up, 12-02; housekeeping-1202.md D1, D2, D7, D10). The label is the hybrid `r` of score-r4.mjs: HP
 * traded with the targeted enemy, in full while the move runs alone (`rClean`: until the next different move or a reflex
 * takes the keys), then discounted. z = adv / sd(adv), adv = r minus the cross-fitted, shrunk stratum mean (training
 * games only).
 *   pos    in training only this: the move dealt enemy HP itself (`attributed`: its own frames or the shots it cast, by
 *          score-r4.mjs; never a move whose only benefit could be damage prevented, which needs a matched control the
 *          logs do not have), rClean > 0 and r > 0. Weight min(WMAX, exp(z / BETA)).
 *   Every other moment has zero action weight in training: no push-down (`unlike`) rows (the owner, 12-02: "i wanted to
 *   move away from spoon feeding"), no `prior` imitation, no pairs, no rule rows (D7). What cannot work is taught by the
 *   flips and the consequence head instead.
 *   Val and the sealed holdout keep their moments: `pos` as above; `unlike` (z < -NEG, or a move that cannot work then)
 *   as a diagnostic outside the gates; the rest go to val_prior.jsonl and holdout_prior.jsonl (D2: split out of val).
 * Selection: the first decision of a run of the same move (`seg`) from every training game, no sample and no per-game cap
 *   (part 2 drew 9,000 segments before the filters, which left about a third of the attributable rows); in rare-fact
 *   contexts every executed decision, weighted 1 / run length, the rare mass scaled to RARE_MASS with no tag over
 *   TAG_CAP of it (D10: `field_standing` was 1,637 of 2,012 rare rows).
 * Dropped: moves not on today's menu for that moment; specials picked short of MP before 2026-11-22 (the old harness
 *   pressed a punch instead, so the outcome belongs to the punch).
 * Split: games of 2026-11-22 and later are the validation set (clean asks only); everything earlier trains.
 *   Round 5 (--split data-r5/split.json, make-split.mjs): the val games of that file instead of the date, and no
 *   moment within its testWindow ticks of a test moment. Rows marking as good a move that cannot work then (a special
 *   short of MP, Louis's transform at 150 HP or more) are dropped on every day (the owner, 2026-11-25); diagonal
 *   dashes (11-18 on) that went well are all taken and weighted DIAG_W; and --transform-rows adds, for Louis below 150
 *   HP with the transform offered and paid for, a row with the transform as target (the owner: "i'd want to
 *   transform below 150 hp").
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { markThrown } from './history.mjs';

const H = 'file:///C:/LF2-Remastered/jev-harness/src';
const { offer, buildAsk } = await import(`${H}/executor/policies.mjs`);
const { semanticState, resetFrameMemory } = await import(`${H}/state/arena.mjs`);
const { profileFor } = await import(`${H}/lf2data/tables.mjs`);
const { studentCopy } = await import(`${H}/state/student.mjs`);

const arg = (k, d) => (process.argv.includes(`--${k}`) ? process.argv[process.argv.indexOf(`--${k}`) + 1] : d);
const OUTDIR = arg('out', 'C:/LF2-Remastered/neon-plan/data-r4');
// Round 4b (council-r4.md, converged plan): natural play >= 50% of the gradient mass, rare-fact moments 15-20%, every
// executed decision in a rare-fact context kept with weight 1/run length (near-duplicates count once together), push-down
// weight about 1.0, a per-game cap high enough not to starve post-rewrite dash_attack.
const N = Number(arg('n', 9000)), NATURAL = 1.0, UNCERTAIN = 0, CAP_GAME = 120, RARE_MASS = 0.18;
const BETA = 1.0, WMAX = 4, NEGW = 1.0, PRIOR = 0.3, VAL_FROM = '2026-11-22';
// The +pos / -unlike cutoffs on z. Set on the old label (+0.25 / -0.75); with the hybrid `r` (score-r4.mjs, lf2-s8 D3)
// and a split, they are set from the training games' segment starts to keep the old label's shares there (council
// lf2-s10, Seat C: 35.9% pos and 21.1% unlike on 20,623 matched training segments; about +0.12 / -0.45).
let POS = 0.25, NEG = 0.75;
const POS_SHARE = 0.359, NEG_SHARE = 0.211;
const MINN = 4, GAP = 15, SHRINK = 10, PAIR_PER = 8, PAIR_STRATUM = 40, PAIRS_MAX = Number(arg('pairs', 6000));
const SPLIT = arg('split', null) && JSON.parse(readFileSync(arg('split'), 'utf8'));
const DIAG_W = Number(arg('diag-weight', SPLIT ? 2 : 1)), DIAG_FROM = '2026-11-18';
const TRANSFORM_HP = 150, TAG_CAP = 0.4;
// D7: no rule rows and no transform rows any more (the owner, 12-02); the old flags are refused, not ignored.
for (const f of ['--rules', '--transform-rows', '--n', '--pairs']) if (process.argv.includes(f)) throw new Error(`${f} is retired (housekeeping D1, D2, D7, D10)`);
const valRun = (r) => (SPLIT ? SPLIT.val.includes(r.run) : r.day >= VAL_FROM);
// The sealed test games (make-split.mjs, council lf2-s8 F): neither trained on nor used to pick the checkpoint; their
// rows go to holdout.jsonl, which was a copy of val.jsonl before (rebuild-r5.sh).
const sealedRun = (r) => !!SPLIT?.sealed?.includes(r.run);
const nearTest = (r) => {
  const ts = SPLIT?.test?.[r.run]; if (!ts) return false;
  const t = Number(r.id.split('/')[1]); return ts.some((x) => Math.abs(x - t) <= SPLIT.testWindow);
};
const RARE = ['field_cast', 'field_standing', 'incoming', 'enemy_open', 'ground_fire', 'enemy_guard_worn', 'our_guard_worn', 'enemy_down', 'low_mp'];

let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const shuffle = (a, r = rnd) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
// The validation pairs draw from their own stream, so what val holds never moves which training pairs are drawn
// (lf2-s10 round 2, Seat C).
let valSeed = 11; const valRnd = () => ((valSeed = (valSeed * 1103515245 + 12345) % 2147483648) / 2147483648);

const rows = readFileSync(`${OUTDIR}/scored.jsonl`, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
// With a split, the baseline each move is judged against, the scale and the cutoffs come from the training games only
// (lf2-s10, Seat C: score-r4.mjs fit them on every game, val and sealed ones included). Same cross-fitted, shrunk
// stratum mean as score-r4.mjs, over training rows.
// Training rows for the fit: not val, not sealed, and not inside a counterfactual test moment's window (Seat C: 6,680
// such rows were in the fit).
const trainRow = (r) => !SPLIT || (!valRun(r) && !sealedRun(r) && !nearTest(r));
if (SPLIT) {
  const agg = (f, field) => { const m = new Map(); for (const r of rows) if (r.fold !== f && trainRow(r)) { const a = m.get(r[field]) || [0, 0]; a[0] += r.r; a[1]++; m.set(r[field], a); } return m; };
  const K = [agg(0, 'key'), agg(1, 'key')], C = [agg(0, 'coarse'), agg(1, 'coarse')], F = [agg(0, 'fighter'), agg(1, 'fighter')];
  const tr = rows.filter(trainRow); const g = tr.reduce((s, r) => s + r.r, 0) / Math.max(1, tr.length);
  for (const r of rows) {
    const k = K[r.fold].get(r.key), c = C[r.fold].get(r.coarse), f = F[r.fold].get(r.fighter);
    const prior = c && c[1] >= 8 ? c[0] / c[1] : f ? f[0] / f[1] : g;
    r.base = +(k ? (k[0] + 10 * prior) / (k[1] + 10) : prior).toFixed(2);
    r.adv = +(r.r - r.base).toFixed(2);
  }
}
const sdRows = rows.filter(trainRow);
const sd = Math.sqrt(sdRows.reduce((s, r) => s + r.adv * r.adv, 0) / sdRows.length);
if (SPLIT) {
  const z = rows.filter((r) => r.seg && trainRow(r)).map((r) => r.adv / sd).sort((a, b) => a - b);
  POS = +z[Math.floor((1 - POS_SHARE) * z.length)].toFixed(3);
  NEG = +(-z[Math.floor(NEG_SHARE * z.length)]).toFixed(3);
}
// run length: consecutive decisions of the same move (rows are in game order; a new run starts at each `seg`)
{ let start = 0; for (let i = 0; i <= rows.length; i++) { if (i === rows.length || (rows[i].seg && i > start)) { for (let k = start; k < i; k++) rows[k].runLen = i - start; start = i; } } }
// Grok's audit: the rare quota is for the facts being taught (our guard broken, John casting, a standing field, ground
// fire), not for common situations such as an incoming shot (5,515 rows had taken most of it)
const RARE_TAGS = ['field_cast', 'field_standing', 'ground_fire'];
const isRare = (r) => r.guardBroken || r.tags.some((t) => RARE_TAGS.includes(t));
for (const r of rows) r.rare = isRare(r);
const segs = rows.filter((r) => r.seg && !nearTest(r));
const sealedRows = segs.filter((r) => sealedRun(r));
const val = segs.filter((r) => valRun(r) && !sealedRun(r)), pool = segs.filter((r) => !valRun(r) && !sealedRun(r));
const rarePool = rows.filter((r) => r.rare && !valRun(r) && !sealedRun(r) && !nearTest(r));

// selection (D2): every segment start of the training games, then the rare-fact decisions; the label decides the rest
const picked = new Map();
const got = { natural: 0, rare: 0 };
for (const r of pool) { picked.set(r.id, r); got.natural++; }
// rare-fact contexts: every executed decision (not only first-of-run), weighted 1/run length below; no per-game cap
const rareGot = {};
for (const r of rarePool) { if (picked.has(r.id)) continue; picked.set(r.id, r); r.rareRow = true; got.rare++; for (const t of [...r.tags.filter((t) => RARE_TAGS.includes(t)), ...(r.guardBroken ? ['our_guard_broken'] : [])]) rareGot[t] = (rareGot[t] || 0) + 1; }

// rebuild asks
const stub = { model: 'export-r4', readyInMs: () => 0 };
const judgements = new Map();
const loadRun = (run) => {
  if (judgements.has(run)) return judgements.get(run);
  const m = new Map(); const f = `C:/LF2-Remastered/jev-harness/runs/${run}/judgements.jsonl`;
  if (existsSync(f)) for (const l of readFileSync(f, 'utf8').split('\n')) { if (!l) continue; try { const j = JSON.parse(l); if (j.tick != null) m.set(j.tick, j); } catch {} }
  judgements.set(run, m); return m;
};
const drop = { notOnMenu: {}, shortOld: 0, noArena: 0, error: 0, pairMenu: 0, neutralNotNatural: 0 };
const out = { train: [], val: [], holdout: [] };
// D2: the training label. Attributed (score-r4.mjs), a clean gain and a gain overall.
const goodMove = (r) => !!r.attributed && r.rClean > 0 && r.r > 0;
const build = (r, split) => {
  const j = loadRun(r.run).get(Number(r.id.split('/')[1]));
  const a0 = markThrown(r.run, j?.arena, j?.tick); if (!a0?.me || !a0.threats?.[0]) { drop.noArena++; return; }
  const name = a0.me.name || r.fighter; const profile = profileFor(name); if (!profile) { drop.noArena++; return; }
  try {
    resetFrameMemory(); // this moment's frames must not read as following the previous row's (Grok's audit)
    const a = { ...a0, nearest: a0.threats[0].gap ?? Infinity };
    const options = offer(a, profile);
    // One ask builder (lf2-s10, Seat C): the student's copy exactly as play sends it, and the teacher's text beside it
    // for the costs the student copy may cut (STUDENT_NUMBERS=learned).
    const qs = buildAsk({ arena: a, options, profile, audience: 'teacher' }).questions;
    // the student's own copy, exactly as play sends it (student.mjs studentCopy: names in front, no move list for the
    // taught fighters, the learned text cut); train_r4.py then runs with its own text rewriting off
    const copy = buildAsk({ arena: a, options, profile, audience: 'student' });
    const state = copy.state, qa = copy.questions.action;
    const opts = qa.criteria || qs.action.criteria || options;
    const names = Object.keys(opts);
    const costOf = (n) => Number(/MP cost (\d+)/.exec(String((qs.action.criteria || options)[n]))?.[1] ?? 0);
    let target, weight, rk;
    const hp = a0.me.hp ?? 0;
    if (!(r.action in opts)) { drop.notOnMenu[r.action] = (drop.notOnMenu[r.action] || 0) + 1; return; }
    const cost = costOf(r.action);
    if (cost && a0.me.mp < cost && r.day < VAL_FROM) { drop.shortOld++; return; }
    const z = r.adv / sd;
    target = { [r.action]: 1 };
    // A move that cannot work in this moment (short of MP, Louis's transform at 150 HP or more), or one a taught fact
    // rules out (defend with our guard broken, a ball into John's forming field, staying put in ground fire): never
    // imitated; on val and the holdout it is a blunder row (D10: they were dropped there).
    const st = copy.state || {};
    const cannotWork = (cost && a0.me.mp < cost) || (r.action === 'special_transform' && hp >= TRANSFORM_HP);
    const ruledOut = (st.me?.guard_state === 'broken' && r.action === 'defend')
      || (r.tags.includes('field_cast') && /Normal ball\.|Piercing ball\.|Ball-breaker\./.test(String(opts[r.action])))
      || ((st.danger || []).some((x) => x.under_you) && ['wait', 'defend'].includes(r.action));
    const heldOut = split === 'val' || split === 'holdout';
    if (cannotWork || ruledOut) {
      if (!heldOut) { drop[cannotWork ? 'cannotWork' : 'ruledOut'] = (drop[cannotWork ? 'cannotWork' : 'ruledOut'] || 0) + 1; return; }
      weight = 1; rk = 'unlike';
    } else if (goodMove(r)) { weight = Math.min(WMAX, Math.exp(z / BETA)); rk = 'pos'; }
    else if (!heldOut) {
      const why = !r.attributed ? 'notAttributed' : r.rClean <= 0 ? 'cleanNotPositive' : 'notPositive';
      drop[why] = (drop[why] || 0) + 1; return;
    } else if (z < -NEG && names.length > 1) { weight = Math.min(1, -z / 2); rk = 'unlike'; }
    else { weight = PRIOR; rk = 'prior'; }
    if (rk === 'pos' && DIAG_W > 1 && r.action === 'dash_attack' && /diagonal/i.test(String(opts.dash_attack))) {
      weight = Math.min(WMAX * DIAG_W, weight * DIAG_W); drop.diagonalUpweighted = (drop.diagonalUpweighted || 0) + 1;
    }
    const blocked = names.filter((n) => costOf(n) > a0.me.mp);
    out[split].push({
      id: r.id, run: r.run, character: name, version: 'r4', names: { me: name, threats: [r.vs] }, state,
      questions: { action: { instructions: qa.instructions ?? qs.action.instructions, options: opts, target, blocked, ...(qa.calc && { calc: qa.calc }) } },
      weight: +(weight * (r.rareRow && split === 'train' ? 1 / (r.runLen || 1) : 1)).toFixed(4), rk,
      cat: r.rareRow ? 'rare' : 'natural',
      outcome: { r: r.r, rClean: r.rClean, ownDmg: r.ownDmg, attributed: !!r.attributed, adv: r.adv, z: +(r.adv / sd).toFixed(2),
        action: r.action, tags: r.tags, day: r.day, model: r.model },
    });
  } catch (e) { drop.error++; if (drop.error < 4) console.error(r.id, e.message); }
};
for (const r of picked.values()) build(r, 'train');
for (const r of val) build(r, 'val');
for (const r of sealedRows) build(r, 'holdout');

// rare-fact mass to RARE_MASS of the outcome rows' total weight, and no tag over TAG_CAP of the rare mass (D10)
const mass = (c) => out.train.filter((x) => x.cat === c).reduce((s, x) => s + x.weight, 0);
const m0 = { natural: mass('natural'), rare: mass('rare') };
const scale = (RARE_MASS * m0.natural) / ((1 - RARE_MASS) * Math.max(1e-9, m0.rare));
for (const x of out.train) if (x.cat === 'rare') x.weight = +(x.weight * scale).toFixed(4);
const tagOf = (x) => x.outcome.tags.find((t) => RARE_TAGS.includes(t)) ?? 'our_guard_broken';
const rareMass = mass('rare'), byTag = {};
for (const x of out.train) if (x.cat === 'rare') byTag[tagOf(x)] = (byTag[tagOf(x)] || 0) + x.weight;
const tagCut = {};
for (const [t, w] of Object.entries(byTag)) if (w > TAG_CAP * rareMass) tagCut[t] = +((TAG_CAP * rareMass) / w).toFixed(3);
for (const x of out.train) if (x.cat === 'rare' && tagCut[tagOf(x)]) x.weight = +(x.weight * tagCut[tagOf(x)]).toFixed(4);
const m1 = { natural: mass('natural'), rare: mass('rare') };
const tot = m1.natural + m1.rare;
const massShare = Object.fromEntries(Object.entries(m1).map(([k, v]) => [k, +(100 * v / tot).toFixed(1) + '%']));
mkdirSync(OUTDIR, { recursive: true });
writeFileSync(`${OUTDIR}/train.jsonl`, out.train.map((x) => JSON.stringify(x)).join('\n') + '\n');
// D2: `prior` rows are split out of val and the holdout into their own files.
const lines = (xs) => xs.map((x) => JSON.stringify(x)).join('\n') + '\n';
writeFileSync(`${OUTDIR}/val.jsonl`, lines(out.val.filter((x) => x.rk !== 'prior')));
writeFileSync(`${OUTDIR}/val_prior.jsonl`, lines(out.val.filter((x) => x.rk === 'prior')));
if (SPLIT?.sealed) {
  writeFileSync(`${OUTDIR}/holdout.jsonl`, lines(out.holdout.filter((x) => x.rk !== 'prior')));
  writeFileSync(`${OUTDIR}/holdout_prior.jsonl`, lines(out.holdout.filter((x) => x.rk === 'prior')));
}
const count = (xs, f) => { const m = {}; for (const x of xs) { const k = f(x); m[k] = (m[k] || 0) + 1; } return Object.fromEntries(Object.entries(m).sort((a, b) => b[1] - a[1])); };
const summary = {
  sd: +sd.toFixed(1), cutoffs: { unlike: -NEG }, pool: pool.length, valPool: val.length, picked: picked.size, got, rareGot,
  train: out.train.length, val: out.val.filter((x) => x.rk !== 'prior').length, valPrior: out.val.filter((x) => x.rk === 'prior').length,
  holdout: out.holdout.filter((x) => x.rk !== 'prior').length, holdoutPrior: out.holdout.filter((x) => x.rk === 'prior').length, tagCut,
  // D2: the published counts: training rows by action, and the moments left out by reason
  trainByAction: count(out.train, (x) => x.outcome.action),
  holdoutFighters: count(out.holdout, (x) => x.character), valFighters: count(out.val, (x) => x.character), drop,
  massShare, rareScale: +scale.toFixed(3), rareRows: count(out.train.filter((x) => x.cat === 'rare'), (x) => x.rk),
  brokenGuardDefend: count(out.train.filter((x) => x.outcome.action === 'defend' && x.state?.me?.guard_state === 'broken'), (x) => x.rk),
  trainKinds: count(out.train, (x) => x.rk), valKinds: count(out.val, (x) => x.rk), holdoutKinds: count(out.holdout, (x) => x.rk),
  trainFighters: count(out.train, (x) => x.character),
  meanWeightPos: +(out.train.filter((x) => x.rk === 'pos').reduce((s, x) => s + x.weight, 0) / Math.max(1, out.train.filter((x) => x.rk === 'pos').length)).toFixed(2),
};
writeFileSync(`${OUTDIR}/export-summary.json`, JSON.stringify(summary, null, 1));
console.log(JSON.stringify(summary, null, 1));
