import { drawnStop } from './stop-draw.mjs';
import { fileURLToPath as repoPath } from 'node:url';
const REPO = repoPath(new URL('../', import.meta.url)).split(String.fromCharCode(92)).join('/').replace(/[/]$/, '');
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { savedArena } from './history.mjs';
import { keptOut } from './kept-out.mjs';

const H = new URL('../src', import.meta.url).href;
const { offer, buildAsk } = await import(`${H}/executor/policies.mjs`);
const { semanticState, resetFrameMemory } = await import(`${H}/state/arena.mjs`);
const { profileFor } = await import(`${H}/lf2data/tables.mjs`);
const { readSavedRow } = await import(`${H}/lf2data/saved-runs.mjs`);
const { label } = await import(`${H}/state/options.mjs`);
const { studentCopy } = await import(`${H}/state/student.mjs`);
const { isBallShotMove } = await import('./paid-cancel.mjs');
const moveForKey = (profile, k) => {
  if (k === 'shoot') return profile?.basicAttack ?? null;
  return (profile?.moves ?? []).find((m) => (m.category === 'special' ? `special_${label(m)}` : label(m)) === k) ?? null;
};

const arg = (k, d) => (process.argv.includes(`--${k}`) ? process.argv[process.argv.indexOf(`--${k}`) + 1] : d);
const OUTDIR = arg('out', `${REPO}/training/data-t5`);
const N = Number(arg('n', 9000)), NATURAL = 1.0, UNCERTAIN = 0, CAP_GAME = 120, RARE_MASS = 0.18;
const BETA = 1.0, WMAX = 4, NEGW = 1.0, PRIOR = 0.3, VAL_FROM = '2026-11-22';
let POS = 0.25, NEG = 0.75;
const POS_SHARE = 0.359, NEG_SHARE = 0.211;
const MINN = 4, GAP = 15, SHRINK = 10, PAIR_PER = 8, PAIR_STRATUM = 40, PAIRS_MAX = Number(arg('pairs', 6000));
const SPLIT = arg('split', null) && JSON.parse(readFileSync(arg('split'), 'utf8'));
const DIAG_W = Number(arg('diag-weight', SPLIT ? 2 : 1)), DIAG_FROM = '2026-11-18';
const TRANSFORM_HP = 150, TAG_CAP = 0.4;
for (const f of ['--rules', '--transform-rows', '--n', '--pairs']) if (process.argv.includes(f)) throw new Error(`${f} is retired (housekeeping D1, D2, D7, D10)`);
const valRun = (r) => (SPLIT ? SPLIT.val.includes(r.run) : r.day >= VAL_FROM);
const sealedRun = (r) => !!SPLIT?.sealed?.includes(r.run);
const heldBack = keptOut(SPLIT);   // sealed plus the split's `excluded` games; only sealed ones go to the holdout file
const testRuns = new Set(Object.keys(SPLIT?.test ?? {}));
const RARE = ['field_cast', 'field_standing', 'incoming', 'enemy_open', 'ground_fire', 'enemy_guard_worn', 'our_guard_worn', 'enemy_down', 'low_mp'];

let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const shuffle = (a, r = rnd) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
let valSeed = 11; const valRnd = () => ((valSeed = (valSeed * 1103515245 + 12345) % 2147483648) / 2147483648);

const rows = readFileSync(`${OUTDIR}/scored.jsonl`, 'utf8').split('\n').filter(Boolean).map((l) => readSavedRow(JSON.parse(l)));
const trainRow = (r) => !SPLIT || (!valRun(r) && !heldBack.has(r.run) && !testRuns.has(r.run));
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
{ let start = 0; for (let i = 0; i <= rows.length; i++) { if (i === rows.length || (rows[i].seg && i > start)) { for (let k = start; k < i; k++) rows[k].runLen = i - start; start = i; } } }
const RARE_TAGS = ['field_cast', 'field_standing', 'ground_fire'];
const isRare = (r) => r.guardBroken || r.tags.some((t) => RARE_TAGS.includes(t));
for (const r of rows) r.rare = isRare(r);
const segs = rows.filter((r) => r.seg && !testRuns.has(r.run));
const sealedRows = segs.filter((r) => sealedRun(r));
const val = segs.filter((r) => valRun(r) && !heldBack.has(r.run)), pool = segs.filter((r) => !valRun(r) && !heldBack.has(r.run));
const rarePool = rows.filter((r) => r.rare && !valRun(r) && !heldBack.has(r.run) && !testRuns.has(r.run));

const picked = new Map();
const got = { natural: 0, rare: 0 };
for (const r of pool) { picked.set(r.id, r); got.natural++; }
const rareGot = {};
for (const r of rarePool) { if (picked.has(r.id)) continue; picked.set(r.id, r); r.rareRow = true; got.rare++; for (const t of [...r.tags.filter((t) => RARE_TAGS.includes(t)), ...(r.guardBroken ? ['our_guard_broken'] : [])]) rareGot[t] = (rareGot[t] || 0) + 1; }

const stub = { model: 'export', readyInMs: () => 0 };
// One game's questions at a time (rows come game by game): all of them at once went past the 6 GB limit on 12-30.
let loaded = { run: null, rows: null };
const loadRun = (run) => {
  if (loaded.run === run) return loaded.rows;
  const m = new Map(); const f = `${REPO}/runs/${run}/judgements.jsonl`;
  if (existsSync(f)) for (const l of readFileSync(f, 'utf8').split('\n')) { if (!l) continue; try { const j = readSavedRow(JSON.parse(l)); if (j.tick != null) m.set(j.tick, j); } catch {} }
  loaded = { run, rows: m }; return m;
};
const drop = { notOnMenu: {}, shortOld: 0, noArena: 0, error: 0, pairMenu: 0, neutralNotNatural: 0, rushAttackRetired: 0 };
const out = { train: [], val: [], holdout: [] };
const goodMove = (r) => !!r.attributed && r.rClean > 0 && r.r > 0;
const build = (r, split) => {
  if (r.fighter && r.vs && r.fighter.toLowerCase() === r.vs.toLowerCase()) return;
  const j = loadRun(r.run).get(Number(r.id.split('/')[1]));
  const a0 = savedArena(r.run, j?.arena, j?.tick); if (!a0?.me || !a0.threats?.[0]) { drop.noArena++; return; }
  const name = a0.me.name || r.fighter; const profile = profileFor(name); if (!profile) { drop.noArena++; return; }
  try {
    resetFrameMemory();
    const a = { ...drawnStop(a0), nearest: a0.threats[0].gap ?? Infinity };
    const options = offer(a, profile);
    const qs = buildAsk({ arena: a, options, profile, audience: 'teacher' }).questions;
    const copy = buildAsk({ arena: a, options, profile, audience: 'student' });
    const state = copy.state, qa = copy.questions.action;
    const opts = qa.criteria || qs.action.criteria || options;
    const names = Object.keys(opts);
    const costOf = (n) => Number(/MP cost (\d+)/.exec(String((qs.action.criteria || options)[n]))?.[1] ?? 0);
    let target, weight, rk;
    const hp = a0.me.hp ?? 0;
    const act = r.action;
    if (act === 'rush_attack') { drop.rushAttackRetired++; return; }
    if (!(act in opts)) { drop.notOnMenu[act] = (drop.notOnMenu[act] || 0) + 1; return; }
    const cost = costOf(act);
    if (cost && a0.me.mp < cost && r.day < VAL_FROM) { drop.shortOld++; return; }
    const z = r.adv / sd;
    target = { [act]: 1 };
    const st = copy.state || {};
    const cannotWork = (cost && a0.me.mp < cost) || (act === 'special_transform' && hp >= TRANSFORM_HP);
    const ruledOut = (st.me?.guard_state === 'broken' && act === 'defend')
      || (r.tags.includes('field_cast') && isBallShotMove(moveForKey(profile, act)))
      || ((st.danger || []).some((x) => x.under_you) && ['wait', 'defend'].includes(act));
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
    if (rk === 'pos' && DIAG_W > 1 && act === 'dash_attack' && /diagonal/i.test(String(opts.dash_attack))) {
      weight = Math.min(WMAX * DIAG_W, weight * DIAG_W); drop.diagonalUpweighted = (drop.diagonalUpweighted || 0) + 1;
    }
    const blocked = names.filter((n) => costOf(n) > a0.me.mp);
    out[split].push({
      id: r.id, run: r.run, character: name, version: 'v1', names: { me: name, threats: [r.vs] }, state,
      questions: { action: { instructions: qa.instructions ?? qs.action.instructions, options: opts, target, blocked } },
      weight: +(weight * (r.rareRow && split === 'train' ? 1 / (r.runLen || 1) : 1)).toFixed(4), rk,
      cat: r.rareRow ? 'rare' : 'natural',
      outcome: { r: r.r, rClean: r.rClean, ownDmg: r.ownDmg, attributed: !!r.attributed, adv: r.adv, z: +(r.adv / sd).toFixed(2),
        action: act, tags: r.tags, day: r.day, model: r.model },
    });
  } catch (e) { drop.error++; if (drop.error < 4) console.error(r.id, e.message); }
};
for (const r of picked.values()) build(r, 'train');
for (const r of val) build(r, 'val');
for (const r of sealedRows) build(r, 'holdout');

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
