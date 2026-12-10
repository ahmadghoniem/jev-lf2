import { fileURLToPath as repoPath } from 'node:url';
const REPO = repoPath(new URL('../', import.meta.url)).split(String.fromCharCode(92)).join('/').replace(/[/]$/, '');
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const RUNS = `${REPO}/runs`;
const arg = (k, d = null) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1] : d; };
const OUT = arg('out', `${REPO}/training/data-t5/scored.jsonl`);
const SINCE = arg('since', '2026-10-22');
const CAP = 45, MIN = 10, KD = 20, WASTE_DIV = 5, GAMMA = 0.93;
const TEN = new Set(['Henry', 'Woody', 'Davis', 'Louis', 'Firen', 'Freeze', 'Dennis', 'Deep', 'John', 'Rudolf']);
const JOHN_CAST = new Set([270, 273, 274, 275, 276, 277]);

const { framesFor, index } = await import('../src/lf2data/tables.mjs');
const { readSavedRow } = await import('../src/lf2data/saved-runs.mjs');
const idOf = (name) => index.find((r) => r.type === 0 && r.character === name)?.id;
const DAMAGING = new Set([0, 15, 16]);
const hitsFrom = (frames, f) => !!frames?.[f] && ((frames[f].itr ?? []).some((i) => DAMAGING.has(i.kind ?? 0) && (i.injury ?? 0) > 0)
  || (frames[f].wpoint ?? []).some((w) => w.kind === 1 && (w.attacking ?? 0) > 0)
  || (frames[f].cpoint ?? []).some((c) => (c.injury ?? 0) > 0));
const NEAR_X = 130, NEAR_Z = 24;
const HIT_LAG = 4;
const PREVENTS = /^(wait|defend|close_distance|close_in|run_in|run_out|jump_back|roll_away|stay_down|flip_|dodge_|special_teleport|special_heal_self|special_invisibility|special_shadow_clones)/;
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
  if (mf.policy === 'force') { skip.force = (skip.force || 0) + 1; continue; }
  if (mf.difficulty !== 'crazy') { skip.notCrazy = (skip.notCrazy || 0) + 1; continue; }
  const ticks = new Map(); let maxTick = 0;
  for (const l of readFileSync(p('ticks.jsonl'), 'utf8').split('\n')) {
    if (!l) continue; try { const t = readSavedRow(JSON.parse(l), mf.character); if (t.tick != null) { ticks.set(t.tick, t); maxTick = Math.max(maxTick, t.tick); } } catch {}
  }
  const js = [];
  for (const l of readFileSync(p('judgements.jsonl'), 'utf8').split('\n')) {
    if (!l) continue; try { const j = readSavedRow(JSON.parse(l), mf.character); if (j.action && j.tick != null) js.push(j); } catch {}
  }
  if (!js.some((j) => j.arena?.me)) { skip.noArena++; continue; }
  games++;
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
  ex.sort((a, b) => a.applied - b.applied || a.tick - b.tick);
  const myFrames = framesFor(idOf(mf.character));
  const runStart = [];
  for (let i = 0; i < ex.length; i++) {
    const same = i > 0 && ex[i - 1].action === ex[i].action && ex[i].tick - ex[i - 1].tick <= 15;
    runStart.push(same ? runStart[i - 1] : i);
  }
  const own = new Map();
  const unattributed = { n: 0 };
  {
    const castBy = new Map();
    let cur = -1;
    const sorted = [...ticks.keys()].sort((a, b) => a - b);
    // Credit a hit (or a cast) to the pick whose keys started the move, not to the pick that is current when it lands:
    // walk back from the striking tick while each frame follows from the one before by `next` (or is held), so the move
    // began at the first frame of that chain. The starter is the pick named on that tick's log line (`applied`, from the
    // clock, can land a tick or two after the keys went in); a reflex tick there means no pick started it.
    const pickAt = (t) => { let i = -1; while (i + 1 < ex.length && ex[i + 1].applied <= t) i++; return i; };
    const moveStart = (s) => {
      for (let n = 0; n < 90; n++) {
        const f = ticks.get(s)?.me?.frame, pf = ticks.get(s - 1)?.me?.frame;
        if (f == null || pf == null) return s;
        if (pf !== f && Math.abs(myFrames?.[pf]?.next ?? -1) !== f) return s;
        s--;
      }
      return s;
    };
    const starter = (s) => {
      const st = moveStart(s), tk = ticks.get(st);
      if (!tk || isReflex(tk)) return -1;
      for (let i = pickAt(st + 3); i >= 0 && ex[i].applied >= st - 30; i--) if (ex[i].action === tk.action) return i;
      return -1;
    };
    for (const k of sorted) {
      while (cur + 1 < ex.length && ex[cur + 1].applied <= k) cur++;
      const tk = ticks.get(k), pk = ticks.get(k - 1);
      const ours = (t) => [...(t?.energy ?? []), ...(t?.items ?? []).filter((x) => x.inFlight)].filter((e) => e.side === 'ours');
      for (const e of ours(tk)) if (!castBy.has(e.slot)) { const by = starter(k); if (by >= 0) castBy.set(e.slot, by); }
      if (!tk?.threats?.[0] || !pk?.threats?.[0] || !pk.me) continue;
      const slot = pk.threats[0].slot, th = tk.threats.find((x) => x.slot === slot), ph = pk.threats[0];
      const lost = th ? ph.hp - th.hp : 0;
      if (!(lost > 0)) continue;
      const shot = ours(pk).filter((e) => Math.abs(e.dx - ph.dx) <= NEAR_X && Math.abs(e.dz - ph.dz) <= NEAR_Z)
        .sort((a, b) => Math.abs(a.dx - ph.dx) - Math.abs(b.dx - ph.dx))[0];
      const strikeD = Array.from({ length: HIT_LAG + 1 }, (_, d) => ticks.get(k - d)?.me?.frame).findIndex((f) => hitsFrom(myFrames, f));
      const melee = strikeD >= 0 ? starter(k - strikeD) : -1;
      const by = shot && castBy.has(shot.slot) ? castBy.get(shot.slot) : melee >= 0 ? melee : null;
      if (by == null) { unattributed.n++; continue; }
      own.set(runStart[by], (own.get(runStart[by]) ?? 0) + lost);
    }
  }
  skip.unattributedHpDrops = (skip.unattributedHpDrops || 0) + unattributed.n;
  for (let i = 0; i < ex.length; i++) {
    const j = ex[i], t0 = ticks.get(j.applied); if (!t0?.me || !t0.threats?.[0]) continue;
    const act = j.action;
    const day = d.slice(0, 10);
    if ((act === 'dash_attack' && day < '2026-11-18') || (act === 'special_teleport_to_enemy' && day < '2026-11-16')
      || (['special_fire_run', 'special_inferno', 'special_whirlwind_kick'].includes(act) && day < '2026-11-16')) { skip.oldExecution = (skip.oldExecution || 0) + 1; continue; }
    const end = Math.min(maxTick, j.applied + CAP);
    const seg = i === 0 || ex[i - 1].action !== j.action || j.tick - ex[i - 1].tick > 15;
    const score = (endTick) => {
      const t1 = ticks.get(endTick) || ticks.get(maxTick); if (!t1?.me || !t1.threats?.[0]) return null;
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
    const slot = t0.threats[0].slot;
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
    const ta = ticks.get(j.tick); if (!ta?.me || !ta.threats?.[0]) continue;
    const cast = (t) => t.threats[0].name === 'John' && JOHN_CAST.has(t.threats[0].frame);
    if (broken(ta.me) !== broken(t0.me) || cast(ta) !== cast(t0) || down(ta.threats[0]) !== down(t0.threats[0])) {
      skip.factChanged = (skip.factChanged || 0) + 1; changed[act] = (changed[act] || 0) + 1; continue;
    }
    const tApplied = t0;
    { const t0 = ta;
    const th = t0.threats[0];
    const dist = Math.hypot(th.dx ?? 0, th.dz ?? 0);
    const probs = Object.values(j.answers?.action?.probabilities || {}).sort((a, b) => b - a);
    rows.push({
      id: `${d}/${j.tick}`, run: d, day: d.slice(0, 10), label: mf.label, commit: mf.commit, prompt: mf.prompt,
      difficulty: mf.difficulty, policy: mf.policy, model: j.model || j.source, fighter: mf.character, vs: mf.vs,
      action: act, seg, menu: Object.keys(j.criteria?.action || {}).length, window: end - j.tick, ...s,
      r: +rHyb.toFixed(1), rClean: +rClean.toFixed(1), cleanTicks: Math.min(end, nextOther) - j.applied, mpOwn,
      ownDmg: own.get(i) ?? 0, cleanEnd: reflexAt <= Math.min(end, nextOther) ? 'reflex' : nextOther <= end ? 'move' : 'cap',
      attributed: (own.get(i) ?? 0) > 0 && !PREVENTS.test(act)
        && !(act === 'special_energy_shield' && day < '2026-12-02'),
      r45: s.r, r30: s30?.r ?? null,
      p: j.answers?.action?.probabilities?.[j.action] ?? j.answers?.action?.probabilities?.[act] ?? null, margin: probs.length > 1 ? +(probs[0] - probs[1]).toFixed(3) : null,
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

const agg = (f, field = 'key') => { const m = new Map(); for (const r of rows) if (r.fold !== f) { const a = m.get(r[field]) || [0, 0]; a[0] += r.r; a[1]++; m.set(r[field], a); } return m; };
const aggF = (f) => { const m = new Map(); for (const r of rows) if (r.fold !== f) { const a = m.get(r.fighter) || [0, 0]; a[0] += r.r; a[1]++; m.set(r.fighter, a); } return m; };
const K = [agg(0), agg(1)], C = [agg(0, 'coarse'), agg(1, 'coarse')], F = [aggF(0), aggF(1)], g = rows.reduce((s, r) => s + r.r, 0) / Math.max(1, rows.length);
for (const r of rows) {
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
