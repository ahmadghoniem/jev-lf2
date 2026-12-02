/**
 * Round 4 outcome scorer and data census (2026-11-23).
 *
 * Changes from score-outcomes.mjs, after the literature check and the Muse Wonder review (reviews/muse-wonder-r1.md):
 * - Games from 2026-10-22 on (raw state logged), both fighters from the ten taught ones only.
 * - Window: fixed 45 ticks (1.5 s). A first try ended each window at the next executed decision, as the Muse
 *   review proposed, but decisions come every ~3 ticks, so windows shrank to the 10-tick floor, specials were
 *   scored before their hit landed, and the sign agreed with the 45-tick score only 49% of the time. Overlap is
 *   handled by the stratum baseline and by `seg` (first decision of a run of the same move), used for weighting.
 *   r30 is kept as the sensitivity check.
 * - No match win/loss term (it credits every move of a won game).
 * - Knockdowns, guard breaks and dizzies count as HP-equivalents (KD constant), both ways.
 * - MP spent with nothing to show (no enemy HP lost, no enemy break/knockdown) costs MP/WASTE_DIV.
 * - Advantage = score minus a cross-fitted stratum mean (2 game-level folds, pre-decision facts only).
 * - Census: counts per fighter, matchup, week, difficulty, policy/model, action; rare tags; and how many
 *   fine strata hold two or more different executed moves (the only places the logs say anything about
 *   an alternative move).
 *
 * Council lf2-s8 D3 (2026-12-01; the user chose Seat C's hybrid: "agreed"): the primary label `r` is no longer the
 * 45-tick HP difference with bonuses. It is HP traded with the enemy the move was aimed at (matched by slot): in full
 * while no other move has started (the clean, event-linked part, `rClean`), then discounted by GAMMA a tick from the
 * move's start, up to CAP. No knock-down bonus (KD) and no waste term in it: on the saved scores removing KD flipped
 * 1,486 of 35,434 signs (317 strict) and 45 -> 30 ticks flipped 5,093; 70.3% of enemy HP drops came after another
 * move had started (Seat C, 464 drops in 25 runs). The old label stays as `r45` and `r30` (sensitivity), and the
 * knock-downs, guard breaks and MP as their own columns. MP is counted only until the next move starts (`mpOwn`): one
 * debit was charged to both a wait and the special that paid it (2026-10-28T16-30-07, asks 1413/1429, tick 1451).
 *
 * Usage: node C:/LF2-Remastered/neon-plan/score-r4.mjs [--out C:/LF2-Remastered/neon-plan/data-r4/scored.jsonl] [--since 2026-10-22]
 */
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const RUNS = 'C:/LF2-Remastered/jev-harness/runs';
const arg = (k, d = null) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1] : d; };
const OUT = arg('out', 'C:/LF2-Remastered/neon-plan/data-r4/scored.jsonl');
const SINCE = arg('since', '2026-10-22');
const CAP = 45, MIN = 10, KD = 20, WASTE_DIV = 5, GAMMA = 0.93;
const TEN = new Set(['Henry', 'Woody', 'Davis', 'Louis', 'Firen', 'Freeze', 'Dennis', 'Deep', 'John', 'Rudolf']);
const JOHN_CAST = new Set([270, 273, 274, 275, 276, 277]);

// D2/D8 (housekeeping-1202.md): which of our things dealt each enemy HP drop. The harness's frame tables say whether our
// fighter's frame carries a damaging box (or a held weapon's attacking point); our flying energy near the enemy says a
// shot did. Old logs have no execution receipts (B8), so this is the replay evidence a label rests on.
const { framesFor, index } = await import('file:///C:/LF2-Remastered/jev-harness/src/lf2data/tables.mjs');
const idOf = (name) => index.find((r) => r.type === 0 && r.character === name)?.id;
const DAMAGING = new Set([0, 15, 16]);
// A damaging box, a held weapon's attacking point, or a hold's punch (its catch point's injury).
const hitsFrom = (frames, f) => !!frames?.[f] && ((frames[f].itr ?? []).some((i) => DAMAGING.has(i.kind ?? 0) && (i.injury ?? 0) > 0)
  || (frames[f].wpoint ?? []).some((w) => w.kind === 1 && (w.attacking ?? 0) > 0)
  || (frames[f].cpoint ?? []).some((c) => (c.injury ?? 0) > 0));
// Our flying shot (energy, or an arrow or star, which are items) this close to the enemy on the tick before it lost HP:
// the logged positions are its centre, and the wind's box reaches about 100 past it (Henry v Firen 11-25: hits with our
// shots 42-74 from the enemy's centre).
const NEAR_X = 130, NEAR_Z = 24;
const HIT_LAG = 4;   // the HP drop is read up to the hit freeze after the box was live
// Moves whose benefit could only be damage prevented; a credit for that needs a matched control (D2), which the logs
// do not have, so they never get an attributed label.
const PREVENTS = /^(wait|defend|close_distance|close_in|run_in|run_out|jump_back|roll_away|stay_down|flip_|dodge_|special_teleport|special_heal_self|special_disappear|special__man)/;
const isReflex = (tk) => !!tk.reflex || String(tk.source || '').startsWith('reflex');
const broken = (s) => s?.doing === 'broken_guard' || s?.doing === 'dizzy';
const down = (s) => /lying|fall|down/.test(String(s?.doing || ''));
const band = (v, edges) => { let i = 0; while (i < edges.length && v >= edges[i]) i++; return i; };

function tagsOf(j, t0) {
  const tags = [], st = j.state || {}, th = t0?.threats?.[0];
  if (th?.name === 'John' && JOHN_CAST.has(th.frame)) tags.push('field_cast');
  if ((st.danger || []).some((d) => /force field/.test(d.what || ''))) tags.push('field_standing');
  if ((st.danger || []).some((d) => d.what && !/force field/.test(d.what) && !d.under_you)) tags.push('incoming');
  if ((st.danger || []).some((d) => d.under_you)) tags.push('ground_fire');
  if (broken(th)) tags.push('enemy_open');
  if (down(th)) tags.push('enemy_down');
  if ((t0?.me?.guard ?? 0) >= 15) tags.push('our_guard_worn');
  if ((th?.guard ?? 0) >= 15) tags.push('enemy_guard_worn');
  if ((t0?.me?.mp ?? 500) < 150) tags.push('low_mp');
  return tags;
}

const dirs = readdirSync(RUNS).filter((d) => /^2026-/.test(d) && d.slice(0, 10) >= SINCE).sort();
const rows = [];
const skip = { noFiles: 0, notTen: 0, noArena: 0, reflex: 0, notRun: 0 };
const changed = {};
let games = 0;

for (const d of dirs) {
  const p = (f) => `${RUNS}/${d}/${f}`;
  if (!existsSync(p('manifest.json')) || !existsSync(p('ticks.jsonl')) || !existsSync(p('judgements.jsonl'))) { skip.noFiles++; continue; }
  let mf; try { mf = JSON.parse(readFileSync(p('manifest.json'), 'utf8')); } catch { skip.noFiles++; continue; }
  if (!TEN.has(mf.character) || !TEN.has(mf.vs)) { skip.notTen++; continue; }
  // Neon's review: single-move stress tests and non-CRAZY games are not the play we train for
  if (mf.policy === 'force') { skip.force = (skip.force || 0) + 1; continue; }
  if (mf.difficulty !== 'crazy') { skip.notCrazy = (skip.notCrazy || 0) + 1; continue; }
  const ticks = new Map(); let maxTick = 0;
  for (const l of readFileSync(p('ticks.jsonl'), 'utf8').split('\n')) {
    if (!l) continue; try { const t = JSON.parse(l); if (t.tick != null) { ticks.set(t.tick, t); maxTick = Math.max(maxTick, t.tick); } } catch {}
  }
  const js = [];
  for (const l of readFileSync(p('judgements.jsonl'), 'utf8').split('\n')) {
    if (!l) continue; try { const j = JSON.parse(l); if (j.action && j.tick != null) js.push(j); } catch {}
  }
  if (!js.some((j) => j.arena?.me)) { skip.noArena++; continue; }
  games++;
  // Executed decisions (Neon's review): the answer is applied on the first tick at or after the time it settled (j.t;
  // the cloud model takes ~8 ticks), and counts as run when that tick carries it and no reflex has the controls. Keys
  // are not required, so a special picked without the MP (nothing pressed) is scored too: it costs the time it idles.
  const ex = [];
  const tickTimes = [...ticks.values()].filter((t) => t.t != null).sort((a, b) => a.tick - b.tick);
  for (const j of js) {
    if (!j.arena?.me) continue;
    let applied = null;
    if (j.t != null) { for (const tk of tickTimes) if (tk.tick >= j.tick && tk.t >= j.t) { applied = tk.tick; break; } } else applied = j.tick;
    if (applied == null || applied - j.tick > 20) { skip.notRun++; continue; }
    let ran = false, rf = false;
    for (let k = applied; k <= applied + 2; k++) {
      const tk = ticks.get(k); if (!tk) continue;
      if (isReflex(tk)) { rf = true; break; }
      if (tk.action === j.action) { ran = true; break; }
    }
    if (ran) { j.applied = applied; ex.push(j); } else if (rf) skip.reflex++; else skip.notRun++;
  }
  // D8: in the order the answers were applied, not asked: an out-of-order reply made the next move's start fall before
  // this one's (61 negative and 87 zero-length clean windows in part 2).
  ex.sort((a, b) => a.applied - b.applied || a.tick - b.tick);
  // D2/D8: each enemy HP drop credited to the move that dealt it: our fighter's own damaging frame credits the move
  // being carried out then; our energy near the enemy credits the move that cast it (the one applied when the object
  // first appeared), so a delayed shot keeps its owner.
  const myFrames = framesFor(idOf(mf.character));
  // A move answered again while it runs is one execution: credit goes to the first answer of the run (the `seg` row),
  // as `seg` below groups them.
  const runStart = [];
  for (let i = 0; i < ex.length; i++) {
    const same = i > 0 && ex[i - 1].action === ex[i].action && ex[i].tick - ex[i - 1].tick <= 15;
    runStart.push(same ? runStart[i - 1] : i);
  }
  const own = new Map();                  // ex index (a run's first answer) -> enemy HP it dealt
  const unattributed = { n: 0 };
  {
    const castBy = new Map();             // our energy slot -> ex index
    let cur = -1;
    const sorted = [...ticks.keys()].sort((a, b) => a - b);
    for (const k of sorted) {
      while (cur + 1 < ex.length && ex[cur + 1].applied <= k) cur++;
      const tk = ticks.get(k), pk = ticks.get(k - 1);
      const ours = (t) => [...(t?.energy ?? []), ...(t?.items ?? []).filter((x) => x.inFlight)].filter((e) => e.side === 'ours');
      for (const e of ours(tk)) if (!castBy.has(e.slot) && cur >= 0) castBy.set(e.slot, cur);
      if (!tk?.threats?.[0] || !pk?.threats?.[0] || !pk.me) continue;
      const slot = pk.threats[0].slot, th = tk.threats.find((x) => x.slot === slot), ph = pk.threats[0];
      const lost = th ? ph.hp - th.hp : 0;
      if (!(lost > 0)) continue;
      const shot = ours(pk).filter((e) => Math.abs(e.dx - ph.dx) <= NEAR_X && Math.abs(e.dz - ph.dz) <= NEAR_Z)
        .sort((a, b) => Math.abs(a.dx - ph.dx) - Math.abs(b.dx - ph.dx))[0];
      const struck = Array.from({ length: HIT_LAG + 1 }, (_, d) => ticks.get(k - d)?.me?.frame).some((f) => hitsFrom(myFrames, f));
      const by = shot && castBy.has(shot.slot) ? castBy.get(shot.slot) : struck && cur >= 0 ? cur : null;
      if (by == null) { unattributed.n++; continue; }
      own.set(runStart[by], (own.get(runStart[by]) ?? 0) + lost);
    }
  }
  skip.unattributedHpDrops = (skip.unattributedHpDrops || 0) + unattributed.n;
  for (let i = 0; i < ex.length; i++) {
    const j = ex[i], t0 = ticks.get(j.applied); if (!t0?.me || !t0.threats?.[0]) continue;
    // moves whose execution was rewritten since: their older outcomes describe the old executor
    const day = d.slice(0, 10);
    if ((j.action === 'dash_attack' && day < '2026-11-18') || (j.action === 'special_teleport_Uj' && day < '2026-11-16')
      || (['special_burn_run', 'special_flame', 'special_c_foot'].includes(j.action) && day < '2026-11-16')) { skip.oldExecution = (skip.oldExecution || 0) + 1; continue; }
    const end = Math.min(maxTick, j.applied + CAP);
    const seg = i === 0 || ex[i - 1].action !== j.action || j.tick - ex[i - 1].tick > 15;
    const score = (endTick) => {
      const t1 = ticks.get(endTick) || ticks.get(maxTick); if (!t1?.me || !t1.threats?.[0]) return null;
      // signed: a heal (ours) or the enemy's drink counts (Neon's review: John's heal scored as pure waste)
      const my = t0.me.hp - t1.me.hp, foe = t0.threats[0].hp - t1.threats[0].hp;
      let foeKd = 0, myKd = 0, mpSpent = 0, prevMp = t0.me.mp;
      for (let k = j.applied + 1; k <= endTick; k++) {
        const tk = ticks.get(k); if (!tk?.me) continue;
        const th = tk.threats?.[0], pth = ticks.get(k - 1)?.threats?.[0], pme = ticks.get(k - 1)?.me;
        if (th && pth && ((broken(th) && !broken(pth)) || (down(th) && !down(pth)))) foeKd = 1;
        if (pme && ((broken(tk.me) && !broken(pme)) || (down(tk.me) && !down(pme)))) myKd = 1;
        if (tk.me.mp < prevMp) mpSpent += prevMp - tk.me.mp; prevMp = tk.me.mp;
      }
      const wasted = mpSpent > 0 && foe <= 0 && !foeKd && my >= 0 ? mpSpent / WASTE_DIV : 0;
      return { r: +(foe - my + KD * (foeKd - myKd) - wasted).toFixed(1), foe, my, foeKd, myKd, mpSpent, wasted: +wasted.toFixed(1) };
    };
    const s = score(end), s30 = score(Math.min(maxTick, j.applied + 30)); if (!s) continue;
    // The hybrid label (D3): HP traded with the targeted enemy, in full until the next different move is applied, then
    // discounted by GAMMA per tick from the start; MP spent counted only in that clean part.
    const slot = t0.threats[0].slot;
    // The clean part ends at the next different move or at a reflex taking the keys (D2; s11 C: a reflex fired inside 44
    // of 459 sampled `rClean > 0` windows).
    let reflexAt = Infinity;
    for (let k = j.applied + 1; k <= end; k++) if (ticks.get(k) && isReflex(ticks.get(k))) { reflexAt = k; break; }
    const nextOther = Math.min(ex.slice(i + 1).find((n) => n.action !== j.action)?.applied ?? Infinity, reflexAt);
    let rHyb = 0, rClean = 0, mpOwn = 0;
    for (let k = j.applied + 1; k <= end; k++) {
      const tk = ticks.get(k), pk = ticks.get(k - 1); if (!tk?.me || !pk?.me) continue;
      const th = tk.threats?.find((x) => x.slot === slot), ph = pk.threats?.find((x) => x.slot === slot);
      const traded = (th && ph ? ph.hp - th.hp : 0) - (pk.me.hp - tk.me.hp);
      const clean = k < nextOther;
      rHyb += (clean ? 1 : GAMMA ** (k - j.applied)) * traded;
      if (clean) { rClean += traded; if (tk.me.mp < pk.me.mp) mpOwn += pk.me.mp - tk.me.mp; }
    }
    // Council round 4b (Neon): every fact, tag and stratum is read at the tick the model was ASKED (what its ask showed),
    // not at the tick the answer was applied; the outcome window still starts at the applied tick. A row whose discrete
    // fact changed in between (our guard broken, John casting, the enemy down) is dropped: its outcome describes another
    // situation (71% of asked-broken-guard defends had recovered by the applied tick).
    const ta = ticks.get(j.tick); if (!ta?.me || !ta.threats?.[0]) continue;
    const cast = (t) => t.threats[0].name === 'John' && JOHN_CAST.has(t.threats[0].frame);
    if (broken(ta.me) !== broken(t0.me) || cast(ta) !== cast(t0) || down(ta.threats[0]) !== down(t0.threats[0])) {
      skip.factChanged = (skip.factChanged || 0) + 1; changed[j.action] = (changed[j.action] || 0) + 1; continue;
    }
    const tApplied = t0;
    { const t0 = ta; // eslint-disable-line no-shadow
    const th = t0.threats[0];
    const dist = Math.hypot(th.dx ?? 0, th.dz ?? 0);
    const probs = Object.values(j.answers?.action?.probabilities || {}).sort((a, b) => b - a);
    rows.push({
      id: `${d}/${j.tick}`, run: d, day: d.slice(0, 10), label: mf.label, commit: mf.commit, prompt: mf.prompt,
      difficulty: mf.difficulty, policy: mf.policy, model: j.model || j.source, fighter: mf.character, vs: mf.vs,
      action: j.action, seg, menu: Object.keys(j.criteria?.action || {}).length, window: end - j.tick, ...s,
      r: +rHyb.toFixed(1), rClean: +rClean.toFixed(1), cleanTicks: Math.min(end, nextOther) - j.applied, mpOwn,
      // D2: enemy HP this move itself dealt (its own frames, or energy it cast, at any time), and whether a label may rest
      // on it: a hit of its own, not a move whose only benefit is damage prevented, and an executor unchanged since.
      ownDmg: own.get(i) ?? 0, cleanEnd: reflexAt <= Math.min(end, nextOther) ? 'reflex' : nextOther <= end ? 'move' : 'cap',
      attributed: (own.get(i) ?? 0) > 0 && !PREVENTS.test(j.action)
        && !(j.action === 'special_force_field' && day < '2026-12-02'),
      r45: s.r, r30: s30?.r ?? null,
      p: j.answers?.action?.probabilities?.[j.action] ?? null, margin: probs.length > 1 ? +(probs[0] - probs[1]).toFixed(3) : null,
      // pre-decision facts only; `threatened` (a hit or shot on its way) keeps defend from being judged against calm moments
      // Muse round 2: enemy fighter, our own state and both guards added
      key: [mf.character, mf.vs, band(dist, [80, 200, 400]), band(t0.me.mp, [50, 150, 300]), th.doing, t0.me.doing,
        band(t0.me.hp - th.hp, [-150, 0, 150]), band(t0.me.guard ?? 0, [15, 30]), band(th.guard ?? 0, [15, 30]),
        j.gates?.threatened ? 'T' : '-', [...new Set((j.state?.danger || []).map((x) => (/force field/.test(x.what || '') ? 'field' : x.under_you ? 'fire' : 'shot')))].sort().join('+') || '-'].join('|'),
      coarse: [mf.character, band(dist, [80, 200, 400]), band(t0.me.mp, [50, 150, 300]), th.doing,
        j.gates?.threatened ? 'T' : '-', (j.state?.danger || []).length ? 'D' : '-'].join('|'),
      guardBroken: broken(t0.me), blocking: /defend|block/.test(String(t0.me.doing || '')),
      tags: tagsOf(j, t0), fold: games % 2, appliedAfter: j.applied - j.tick, appliedDoing: tApplied.me.doing,
    });
    }
  }
}

// cross-fitted stratum baseline: mean r of the other fold in the same key, else fighter mean, else global
const agg = (f, field = 'key') => { const m = new Map(); for (const r of rows) if (r.fold !== f) { const a = m.get(r[field]) || [0, 0]; a[0] += r.r; a[1]++; m.set(r[field], a); } return m; };
const aggF = (f) => { const m = new Map(); for (const r of rows) if (r.fold !== f) { const a = m.get(r.fighter) || [0, 0]; a[0] += r.r; a[1]++; m.set(r.fighter, a); } return m; };
const K = [agg(0), agg(1)], C = [agg(0, 'coarse'), agg(1, 'coarse')], F = [aggF(0), aggF(1)], g = rows.reduce((s, r) => s + r.r, 0) / Math.max(1, rows.length);
for (const r of rows) {
  // fine key, shrunk toward the coarse key (10 pseudo-rows), which falls back to the fighter mean
  const k = K[r.fold].get(r.key), c = C[r.fold].get(r.coarse), f = F[r.fold].get(r.fighter);
  const prior = c && c[1] >= 8 ? c[0] / c[1] : f ? f[0] / f[1] : g;
  r.base = +(k ? (k[0] + 10 * prior) / (k[1] + 10) : prior).toFixed(2);
  r.adv = +(r.r - r.base).toFixed(2);
}

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');

const count = (fn) => { const m = {}; for (const r of rows) { const k = fn(r); m[k] = (m[k] || 0) + 1; } return Object.fromEntries(Object.entries(m).sort((a, b) => b[1] - a[1])); };
const games_ = (fn) => { const m = {}; const seen = new Set(); for (const r of rows) { const k = fn(r) + '#' + r.run; if (seen.has(k)) continue; seen.add(k); m[fn(r)] = (m[fn(r)] || 0) + 1; } return Object.fromEntries(Object.entries(m).sort((a, b) => b[1] - a[1])); };
const byAction = {};
for (const r of rows) { const a = (byAction[r.action] ||= { n: 0, segs: 0, adv: 0, r: 0, wasted: 0 }); a.n++; a.segs += r.seg ? 1 : 0; a.adv += r.adv; a.r += r.r; a.wasted += r.wasted > 0 ? 1 : 0; }
for (const a of Object.values(byAction)) { a.adv = +(a.adv / a.n).toFixed(1); a.r = +(a.r / a.n).toFixed(1); a.wasted = +(100 * a.wasted / a.n).toFixed(0) + '%'; }
// alternative-move coverage: strata with >=2 actions holding >=5 executed examples each
const strata = new Map();
for (const r of rows) { if (!r.seg) continue; const m = strata.get(r.coarse) || new Map(); m.set(r.action, (m.get(r.action) || 0) + 1); strata.set(r.coarse, m); }
let multi = 0, multiRows = 0;
for (const m of strata.values()) { const ok = [...m.entries()].filter(([, n]) => n >= 5); if (ok.length >= 2) { multi++; multiRows += ok.reduce((s, [, n]) => s + n, 0); } }
const tagCount = {}; for (const r of rows) for (const t of r.tags) tagCount[t] = (tagCount[t] || 0) + 1;
const sens = rows.filter((r) => r.r30 != null && r.r45 !== 0); const agree = sens.filter((r) => Math.sign(r.r45) === Math.sign(r.r30)).length;
const hyb = rows.filter((r) => r.r45 !== 0); const hybAgree = hyb.filter((r) => Math.sign(r.r) === Math.sign(r.r45)).length;

const summary = {
  games, decisions: rows.length, skipped: skip,
  gamesPerFighter: games_((r) => r.fighter), gamesPerDay: games_((r) => r.day), gamesPerDifficulty: games_((r) => r.difficulty),
  gamesPerModel: games_((r) => String(r.model).replace('decision-models/', '')), topMatchups: Object.fromEntries(Object.entries(games_((r) => `${r.fighter} v ${r.vs}`)).slice(0, 25)),
  matchupsCovered: Object.keys(games_((r) => `${r.fighter} v ${r.vs}`)).length,
  rareTags: tagCount, byAction,
  strata: strata.size, strataWithTwoMovesOrMore: multi, rowsInThem: multiRows,
  segments: rows.filter((r) => r.seg).length,
  factChangedByAction: Object.fromEntries(Object.entries(changed).sort((a, b) => b[1] - a[1]).slice(0, 12)),
  defendBy: (() => { const m = {}; for (const r of rows) if (r.action === 'defend' && r.seg) { const k = `guard ${r.guardBroken ? 'broken' : 'ok'}, ${r.blocking ? 'already blocking' : 'not blocking'}, ${r.tags.includes('incoming') ? 'shot coming' : 'no shot'}`; const a = (m[k] ||= { n: 0, adv: 0, my: 0 }); a.n++; a.adv += r.adv; a.my += r.my; } for (const a of Object.values(m)) { a.adv = +(a.adv / a.n).toFixed(1); a.my = +(a.my / a.n).toFixed(1); } return m; })(),
  window45vs30SignAgreement: +(100 * agree / Math.max(1, sens.length)).toFixed(1) + '%',
  hybridVsOld45SignAgreement: +(100 * hybAgree / Math.max(1, hyb.length)).toFixed(1) + '%',
  cleanShareOfWindow: +(rows.reduce((s, r) => s + Math.max(0, r.cleanTicks), 0) / Math.max(1, rows.reduce((s, r) => s + (r.window - r.appliedAfter), 0))).toFixed(3),
  advSpread: (() => { const a = rows.map((r) => r.adv).sort((x, y) => x - y); const q = (p) => a[Math.floor(p * (a.length - 1))]; return { p10: q(0.1), p50: q(0.5), p90: q(0.9), zeroRewardPct: +(100 * rows.filter((r) => r.r === 0).length / rows.length).toFixed(1) }; })(),
};
writeFileSync(OUT.replace(/\.jsonl$/, '-summary.json'), JSON.stringify(summary, null, 1));
console.log(JSON.stringify(summary, null, 1));
