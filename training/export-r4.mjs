/**
 * Round 4 training export (2026-11-23): picks moments from data-r4/scored.jsonl, rebuilds each ask with TODAY's harness
 * code (neon/clean-vision: raw facts, no advice), and writes rows in train_vela.py's format with an outcome target.
 *
 *   cd C:/LF2-Remastered/jev-harness && node ../neon-plan/export-r4.mjs [--n 14000] [--out ../neon-plan/data-r4]
 *
 * Row kinds (`rk`, read by r4/train_r4.py), after Muse Wonder's round-2 review (reviews/muse-wonder-r2.md):
 *   z = adv / sd(adv) (adv from score-r4.mjs: 45-tick outcome minus the cross-fitted, shrunk stratum mean)
 *   pos    z >  POS: imitate the executed move, weight min(WMAX, exp(z / BETA))
 *   prior  POS >= z >= -NEG, natural sample only: imitate at PRIOR weight (keeps common moments sane)
 *   unlike z < -NEG: push the executed move down only, -log(1 - p), weight min(1, -z / 2) * NEGW; not for `defend`
 *          (its loss is mostly late starts under the cloud model's ~8-tick reply: "already blocking" defend is -2.9,
 *          "not blocking yet" -11 to -19), which the local model's ~2-tick reply may not share
 *   pair   from coarse strata where two moves were both executed (>= MINN segment starts each) and their shrunk mean
 *          advantages differ by more than GAP HP: the better move should score above the worse one, on real moments of
 *          that stratum whose rebuilt menu offers both. The only rows that say anything about a move not taken.
 * Selection: only the first decision of a run of the same move (`seg`), at most CAP_GAME rows per game;
 *   NATURAL share drawn at random (keeps the natural mix of moments), the rest from rare tags and uncertain moments.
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
const TRANSFORM_HP = 150, RULE_W = Number(arg('rule-weight', 1)), TRANSFORM_ROWS = process.argv.includes('--transform-rows');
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

// selection
const picked = new Map(), perGame = {};
const take = (r) => { if (picked.has(r.id) || (perGame[r.run] || 0) >= CAP_GAME) return false; picked.set(r.id, r); perGame[r.run] = (perGame[r.run] || 0) + 1; return true; };
const want = { natural: Math.round(N * NATURAL), uncertain: Math.round(N * UNCERTAIN) };
want.rare = N - want.natural - want.uncertain;
const got = { natural: 0, uncertain: 0, rare: 0 };
for (const r of shuffle([...pool])) { if (got.natural >= want.natural) break; if (take(r)) got.natural++; }
// round 5: every diagonal dash that went well, not a sample of them (11-18/19 had 491 picks and 15 pos rows in r4)
got.diagonal = 0;
if (DIAG_W > 1) for (const r of pool) if (r.action === 'dash_attack' && r.day >= DIAG_FROM && r.adv / sd > POS && take(r)) got.diagonal++;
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
const natural = new Set([...picked.values()].slice(0, got.natural).map((r) => r.id));
const build = (r, split, pair = null) => {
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
    if (pair?.rule) {
      // the owner's rule row: Louis below 150 HP, the transform on the menu and paid for
      if (!(pair.rule in opts) || hp >= TRANSFORM_HP || costOf(pair.rule) > a0.me.mp) { drop.ruleNotOpen = (drop.ruleNotOpen || 0) + 1; return; }
      target = { [pair.rule]: 1 }; weight = RULE_W; rk = 'pos';
    } else if (pair) {
      if (!(pair.better in opts) || !(pair.worse in opts)) { drop.pairMenu++; return; }
      if (pair.better === 'special_transform' && hp >= TRANSFORM_HP) { drop.cannotWork = (drop.cannotWork || 0) + 1; return; }
      // Neon's review: never push up a move this moment cannot pay for
      if (costOf(pair.better) > a0.me.mp) { drop.pairUnaffordable = (drop.pairUnaffordable || 0) + 1; return; }
      target = { [pair.better]: 1 }; weight = pair.weight; rk = 'pair';
    } else {
      if (!(r.action in opts)) { drop.notOnMenu[r.action] = (drop.notOnMenu[r.action] || 0) + 1; return; }
      const cost = costOf(r.action);
      if (cost && a0.me.mp < cost && r.day < VAL_FROM) { drop.shortOld++; return; }
      const z = r.adv / sd;
      target = { [r.action]: 1 };
      // round 5 (the owner): never imitate a move that cannot work in this moment, on any day; pushing it down stays.
      // Louis's transform below 150 HP is not pushed down either: the owner wants it there (--transform-rows).
      if (SPLIT && !(z < -NEG) && ((cost && a0.me.mp < cost) || (r.action === 'special_transform' && hp >= TRANSFORM_HP))) { drop.cannotWork = (drop.cannotWork || 0) + 1; return; }
      if (TRANSFORM_ROWS && z < -NEG && r.action === 'special_transform' && hp < TRANSFORM_HP) { drop.transformUnlike = (drop.transformUnlike || 0) + 1; return; }
      // Grok's audit: a real row may never imitate a move a taught rule rules out in that moment (defend with our guard
      // broken, a ball into John's forming field, staying put in ground fire); such rows can only push the move down
      const st = copy.state || {};
      const ruledOut = (st.me?.guard_state === 'broken' && r.action === 'defend')
        || (r.tags.includes('field_cast') && /Normal ball\.|Piercing ball\.|Ball-breaker\./.test(String(opts[r.action])))
        || ((st.danger || []).some((x) => x.under_you) && ['wait', 'defend'].includes(r.action));
      if (ruledOut && !(z < -NEG)) { drop.ruledOutNotNegative = (drop.ruledOutNotNegative || 0) + 1; return; }
      if (z > POS) { weight = Math.min(WMAX, Math.exp(z / BETA)); rk = 'pos'; }
      else if (z < -NEG && names.length > 1) { weight = Math.min(1, -z / 2) * NEGW; rk = 'unlike'; }
      // neutral rows kept on val and the sealed holdout (Seat A: 1,607 of 3,898 sealed moments were dropped) and in the
      // natural sample; neutral rare rows kept (1/run length below)
      else if (split === 'val' || split === 'holdout' || natural.has(r.id) || r.rareRow) { weight = PRIOR; rk = 'prior'; }
      else { drop.neutralNotNatural++; return; }
    }
    if (!pair && rk === 'pos' && DIAG_W > 1 && r.action === 'dash_attack' && /diagonal/i.test(String(opts.dash_attack))) {
      weight = Math.min(WMAX * DIAG_W, weight * DIAG_W); drop.diagonalUpweighted = (drop.diagonalUpweighted || 0) + 1;
    }
    const blocked = names.filter((n) => costOf(n) > a0.me.mp);
    out[split].push({
      id: r.id, run: r.run, character: name, version: 'r4', names: { me: name, threats: [r.vs] }, state,
      questions: { action: { instructions: qa.instructions ?? qs.action.instructions, options: opts, target, blocked, ...(qa.calc && { calc: qa.calc }) } },
      weight: +(weight * (!pair && r.rareRow && split === 'train' ? 1 / (r.runLen || 1) : 1)).toFixed(4), rk,
      cat: pair?.rule ? 'rule' : pair ? 'pair' : r.rareRow ? 'rare' : 'natural', ...(pair && !pair.rule ? { pair: [pair.better, pair.worse] } : {}),
      outcome: { r: r.r, adv: r.adv, z: +(r.adv / sd).toFixed(2), action: r.action, tags: r.tags, day: r.day, model: r.model, ...(pair ? { gap: pair.gap, stratum: r.mid } : {}) },
    });
  } catch (e) { drop.error++; if (drop.error < 4) console.error(r.id, e.message); }
};
// A moment a rule row labels is not also an outcome row (Seat C: the two could teach opposite picks).
const ruleMoments = new Set();
if (arg('rules')) for (const l of readFileSync(arg('rules'), 'utf8').split('\n')) { if (l) { const id = JSON.parse(l).id; if (!/syn/.test(id)) ruleMoments.add(id.split('/').slice(0, 2).join('/')); } }
for (const r of picked.values()) { if (ruleMoments.has(r.id)) { drop.ruleMoment = (drop.ruleMoment || 0) + 1; continue; } build(r, 'train'); }
for (const r of val) build(r, 'val');
for (const r of sealedRows) build(r, 'holdout');
// round 5 rule rows: every Louis moment of the training games (the transform is rare: 15 of 142 offers were under 150 HP)
if (TRANSFORM_ROWS) for (const r of pool) if (r.fighter === 'Louis') build(r, 'train', { rule: 'special_transform' });
// Part 2 rule rows (rule-rows.mjs, built under the same student copy): training games only, checked again here.
let ruleRows = 0;
if (arg('rules')) {
  for (const l of readFileSync(arg('rules'), 'utf8').split('\n')) {
    if (!l) continue; const x = JSON.parse(l);
    if (!x.run || valRun(x) || sealedRun(x)) { drop.ruleHeldOut = (drop.ruleHeldOut || 0) + 1; continue; }
    out.train.push(x); ruleRows++;
  }
}

// pairs: shrunk mean advantage per FINE stratum x move (Neon's review: the coarse key mixed opponents, danger types,
// guards and HP), from TRAINING games' segment starts only
const st = new Map();
// mid key: fine key without our activity, HP difference and enemy guard (too sparse to contrast moves); keeps the
// opponent, distance, MP, enemy activity, our guard band, threat and danger type (Neon: at least vs + danger type + guard)
// our own activity (p[5]) kept so a broken guard and a healthy one never share a stratum (Grok's audit)
const midOf = (r) => { const p = r.key.split("|"); return [p[0], p[1], p[2], p[3], p[4], p[5], p[7], p[9], p[10]].join("|"); };
for (const r of [...pool, ...val]) r.mid = midOf(r);
for (const r of pool) { const m = st.get(r.mid) || new Map(); const a = m.get(r.action) || { n: 0, s: 0, rows: [] }; a.n++; a.s += r.adv; a.rows.push(r); m.set(r.action, a); st.set(r.mid, m); }
const pairSpecs = [];
for (const [key, m] of st) {
  const tot = [...m.values()].reduce((s, a) => s + a.s, 0) / [...m.values()].reduce((s, a) => s + a.n, 0);
  const mv = [...m.entries()].filter(([, a]) => a.n >= MINN).map(([act, a]) => ({ act, n: a.n, mean: (a.s + SHRINK * tot) / (a.n + SHRINK), rows: a.rows }));
  const specs = [];
  for (let i = 0; i < mv.length; i++) for (let k = 0; k < mv.length; k++) {
    const A = mv[i], B = mv[k]; const gap = A.mean - B.mean; if (gap <= GAP) continue;
    specs.push({ key, better: A.act, worse: B.act, gap: +gap.toFixed(1), weight: +Math.min(2, gap / 30).toFixed(2), rows: [...A.rows, ...B.rows], valKey: key });
  }
  let left = PAIR_STRATUM;
  for (const s of shuffle(specs)) { if (left <= 0) break; const k = Math.min(PAIR_PER, left); pairSpecs.push({ ...s, take: k }); left -= k; }
}
const pairStats = { strata: new Set(pairSpecs.map((s) => s.key)).size, specs: pairSpecs.length, train: 0, val: 0 };
const valByKey = new Map(); for (const r of val) { const a = valByKey.get(r.mid) || []; a.push(r); valByKey.set(r.mid, a); }
for (const s of shuffle(pairSpecs)) {
  if (pairStats.train >= PAIRS_MAX) break;
  let n = 0; for (const r of shuffle([...s.rows])) { if (n >= s.take) break; const before = out.train.length; build(r, 'train', s); if (out.train.length > before) { n++; pairStats.train++; } }
  // validation pairs: moments from Nov 22+ games in the same stratum, labelled by the training games' means
  let v = 0; for (const r of shuffle([...(valByKey.get(s.key) || [])], valRnd)) { if (v >= 2) break; const before = out.val.length; build(r, 'val', s); if (out.val.length > before) { v++; pairStats.val++; } }
}

// rare-fact mass to RARE_MASS of the outcome rows' total weight (flipped-fact rows and Fact School are added in training
// and reported there); natural play keeps the rest minus the pairs
const mass = (c) => out.train.filter((x) => x.cat === c).reduce((s, x) => s + x.weight, 0);
const m0 = { natural: mass('natural'), rare: mass('rare'), pair: mass('pair') };
const scale = (RARE_MASS * (m0.natural + m0.pair)) / ((1 - RARE_MASS) * Math.max(1e-9, m0.rare));
for (const x of out.train) if (x.cat === 'rare') x.weight = +(x.weight * scale).toFixed(4);
const m1 = { natural: mass('natural'), rare: mass('rare'), pair: mass('pair') };
const tot = m1.natural + m1.rare + m1.pair;
const massShare = Object.fromEntries(Object.entries(m1).map(([k, v]) => [k, +(100 * v / tot).toFixed(1) + '%']));
mkdirSync(OUTDIR, { recursive: true });
writeFileSync(`${OUTDIR}/train.jsonl`, out.train.map((x) => JSON.stringify(x)).join('\n') + '\n');
writeFileSync(`${OUTDIR}/val.jsonl`, out.val.map((x) => JSON.stringify(x)).join('\n') + '\n');
if (SPLIT?.sealed) writeFileSync(`${OUTDIR}/holdout.jsonl`, out.holdout.map((x) => JSON.stringify(x)).join('\n') + '\n');
const count = (xs, f) => { const m = {}; for (const x of xs) { const k = f(x); m[k] = (m[k] || 0) + 1; } return Object.fromEntries(Object.entries(m).sort((a, b) => b[1] - a[1])); };
const summary = {
  sd: +sd.toFixed(1), cutoffs: { pos: POS, unlike: -NEG }, ruleRows, pool: pool.length, valPool: val.length, picked: picked.size, got, rareGot,
  train: out.train.length, val: out.val.length, holdout: out.holdout.length,
  holdoutFighters: count(out.holdout, (x) => x.character), valFighters: count(out.val, (x) => x.character), drop,
  massShare, rareScale: +scale.toFixed(3), rareRows: count(out.train.filter((x) => x.cat === 'rare'), (x) => x.rk),
  brokenGuardDefend: count(out.train.filter((x) => x.outcome.action === 'defend' && x.state?.me?.guard_state === 'broken'), (x) => x.rk),
  pairStats, trainKinds: count(out.train, (x) => x.rk), valKinds: count(out.val, (x) => x.rk), trainFighters: count(out.train, (x) => x.character),
  trainPairsTop: Object.fromEntries(Object.entries(count(out.train.filter((x) => x.rk === 'pair'), (x) => `${x.pair[0]} > ${x.pair[1]}`)).slice(0, 15)),
  trainTopActions: Object.fromEntries(Object.entries(count(out.train, (x) => x.outcome.action)).slice(0, 20)),
  meanWeightPos: +(out.train.filter((x) => x.rk === 'pos').reduce((s, x) => s + x.weight, 0) / Math.max(1, out.train.filter((x) => x.rk === 'pos').length)).toFixed(2),
};
writeFileSync(`${OUTDIR}/export-summary.json`, JSON.stringify(summary, null, 1));
console.log(JSON.stringify(summary, null, 1));
