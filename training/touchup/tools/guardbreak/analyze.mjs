// Guard-break cost: HP lost in the 30 ticks after a guard-breaking block vs after an unblocked hit,
// per enemy move key, per arm and per game. Read-only over runs/ + build/.
//
// Tick rows hold `me.hp` (and each enemy threat's `hp`) every tick, 30 a second.
// HP lost at tick T (index i) = max(0, hp[i-1] - hp[i]). A 30-tick window at event index i covers
// rows [i, i+30] (the event's own tick plus the next 30) -- `hp30` -- or [i+1, i+30] -- `hp30After`
// (strictly after the event tick, the shape training/touchup/tools/guard-breaks.mjs used).
// Windows that overlap inside a run are merged for every arm/game total so no HP tick is counted twice
// (`mergedLoss`); per-move means/medians are per event and can share HP (see the overlap share printed).
//
// Event detection
//  - break: me.doing turns 'broken_guard'. Move key = the hit receipt's `move` when the run logs `hits`
//    (hits[].guardBroken), else `<enemy>.<frame name>` from the enemy the reflex's own `incoming` saw landing.
//  - unblocked: me was NOT 'blocking' on the previous tick and hp fell, and the run logged a hit receipt for
//    victim 0 with blocked===false (or, when a run has no `hits`, me.doing entered a hit-result state).
import { framesFor, idFor } from '../../../../src/lf2data/tables.mjs';
import { oldSwingBlockWorks, lines } from './replay-incoming.mjs';
import { nextHit, BODY_HALF } from '../../../../src/lf2data/frames.mjs';
import { Z_TOLERANCE, Y_TOLERANCE } from '../../../../src/state/arena.mjs';

const HIT_STATES = new Set(['staggered', 'falling', 'knocked_down', 'dizzy', 'frozen', 'burning', 'caught',
  'lifting', 'thrown', 'flipped', 'inch', 'broken_guard']);
const WINDOW = 30;

export function bdefendOf(id, frame = null) {
  const frames = framesFor(id) ?? {};
  const boxes = (f) => (f?.itr ?? []).filter((i) => i.kind === 0 || i.kind === 9);
  let most = 0, found = false;
  const take = (f) => { for (const i of boxes(f)) { found = true; most = Math.max(most, i.bdefend ?? 0); } };
  if (frame == null) for (const f of Object.values(frames)) take(f);
  else for (let k = frame, seen = new Set(); frames[k] && !seen.has(k); k = Math.abs(frames[k].next)) { seen.add(k); take(frames[k]); }
  return found ? most : 16;
}
// Enemy threats whose hit box is live now (or within `within`) and whose reach covers us (the reflex's
// `incoming` test), with the move name and guard cost each would land.
export function landingThreats(row, within = 0) {
  const out = [];
  for (const t of row.threats ?? []) {
    if (Math.abs(t.dz) > Z_TOLERANCE || Math.abs(t.dy) > Y_TOLERANCE) continue;
    const id = t.id ?? idFor(t.name);
    const hit = nextHit(framesFor(id), t.frame, t.waiting ?? 0, within);
    if (!hit) continue;
    const facesUs = (t.facing === 'right') === (t.dx < 0);
    const reach = facesUs ? Math.max(hit.reach, hit.sweep ?? 0) : hit.reach;
    if (Math.abs(t.dx) - BODY_HALF > reach) continue;
    out.push({ slot: t.slot, name: t.name, doing: t.doing, frame: t.frame, ticks: hit.ticks,
      bdefend: bdefendOf(id, t.frame), move: framesFor(id)?.[t.frame]?.name ?? 'attack' });
  }
  return out;
}
// Search back over the last few ticks for the enemy swing that landed at index i: a threat whose hit box was
// live on one of those ticks with its reach covering us. Used when a run logs no `hits` receipt.
function swungInto(row, prev, i) {
  for (let back = 0; back <= 3; back++) {
    const r = back === 0 ? row : prev[back - 1];
    if (!r) continue;
    const cands = landingThreats(r, back);
    if (cands.length) return cands[0];
  }
  return null;
}
// A thrown weapon / ball / star about to land on us: an airborne hostile object closing within reach this tick.
// Older runs keep balls in `energy[]` (no `inFlight`), newer ones in `items[]` with `inFlight`.
function landingItem(row) {
  for (const it of [...(row.items ?? []), ...(row.energy ?? [])]) {
    const flying = it.inFlight ?? (it.state === 'flying');
    if (!flying || !it.closing) continue;
    if (!(it.hostile || it.side === 'foe')) continue;
    if (Math.abs(it.dz ?? 0) > 14) continue;
    if (Math.abs(it.range ?? 0) > 55) continue;
    return it;
  }
  return null;
}
function whoHeld(row) { return row.source === 'reflex' ? `reflex:${row.reflexKind}` : row.source ?? 'none'; }

// HP lost to us (sum of per-tick me.hp drops) over rows [from..to].
function lossIn(rows, from, to) {
  let lost = 0;
  for (let j = Math.max(1, from); j <= to && j < rows.length; j++) {
    if (!rows[j].me || !rows[j - 1]?.me) continue;
    lost += Math.max(0, (rows[j - 1].me.hp ?? 0) - (rows[j].me.hp ?? 0));
  }
  return lost;
}
// HP dealt to enemies over rows [from..to]: sum of per-tick enemy hp drops, matched by slot (never index).
function dealtIn(rows, from, to) {
  let dealt = 0;
  for (let j = Math.max(1, from); j <= to && j < rows.length; j++) {
    const prev = new Map((rows[j - 1].threats ?? []).map((t) => [t.slot, t.hp]));
    for (const t of rows[j].threats ?? []) {
      const was = prev.get(t.slot);
      if (was != null && t.hp != null) dealt += Math.max(0, was - t.hp);
    }
  }
  return dealt;
}

export function eventsInRun(dir) {
  let rows;
  try { rows = lines(`${dir}/ticks.jsonl`).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); }
  catch { return { dir, rows: [], events: [] }; }
  // The item that was airborne and closing on our line just before each tick (for no-receipt runs).
  const itemLanded = (i) => { for (let j = i; j >= Math.max(1, i - 3); j--) { const it = landingItem(rows[j]); if (it) return it; } return null; };
  const events = [];
  for (let i = 1; i < rows.length; i++) {
    const b = rows[i], p = rows[i - 1];
    if (!b.me || !p.me) continue;
    const drop = Math.max(0, (p.me.hp ?? 0) - (b.me.hp ?? 0));
    const recs = (b.hits ?? []).filter((h) => h.victim === 0);
    const turnBreak = b.me.doing === 'broken_guard' && p.me.doing !== 'broken_guard';

    const to = Math.min(rows.length - 1, i + WINDOW);
    const hitsIn = [];
    for (let j = i; j <= to; j++) for (const h of rows[j].hits ?? []) if (h.victim === 0) hitsIn.push(h);
    const brokenEnd = (() => { let j = i; while (j < rows.length && rows[j].me?.doing === 'broken_guard') j++; return j; })();
    const common = {
      tick: b.tick, idx: i, run: dir, who: whoHeld(p), windowTo: to,
      hp30: lossIn(rows, i, i + WINDOW), hp30After: lossIn(rows, i + 1, i + WINDOW),
      hpWhileBroken: lossIn(rows, i, brokenEnd),
      hpAfterRecovery: lossIn(rows, brokenEnd, Math.min(rows.length - 1, brokenEnd + 20)),
      brokenTicks: brokenEnd - i,
      hitsInWindow: hitsIn.length, hitsInWindowUnblocked: hitsIn.filter((h) => h.blocked === false).length,
      dealt30: dealtIn(rows, i, i + WINDOW), drop, hasHits: b.hits !== undefined,
      guardAt: b.me.guard ?? 0, guardPrev: p.me.guard ?? 0,
    };

    if (turnBreak) {
      const rec = recs.find((h) => h.guardBroken) ?? recs[0] ?? null;
      const cand = swungInto(b, [p], i) ?? landingThreats(b, 3)[0] ?? null;
      const item = itemLanded(i);
      const moveKey = rec?.move
        ?? (item ? `thrown:${item.name}` : cand ? `${cand.name}.${cand.move}` : 'unknown');
      events.push({ ...common, kind: 'break', moveKey,
        guardBefore: p.me.guard, guardAfter: b.me.guard,
        bdefend: rec ? null : cand?.bdefend ?? null, cand: cand ?? null });
      continue;
    }
    if (p.me.doing === 'blocking') continue;              // a hit taken behind the guard is not "unblocked"
    const recUnblocked = recs.find((h) => h.blocked === false);
    const turnHit = HIT_STATES.has(b.me.doing) && b.me.doing !== 'broken_guard' && b.me.doing !== p.me.doing;
    const isUnblocked = b.hits !== undefined ? !!recUnblocked : (drop > 0 && turnHit);
    if (!isUnblocked || drop <= 0) continue;
    const cand = swungInto(b, [p], i) ?? null;
    const item = itemLanded(i);
    const moveKey = recUnblocked?.move ?? (item ? `thrown:${item.name}` : cand ? `${cand.name}.${cand.move}` : 'unknown');
    events.push({ ...common, kind: 'unblocked', moveKey, bdefend: recUnblocked ? null : cand?.bdefend ?? null, cand: cand ?? null });
  }
  return { dir, rows, events };
}

// Merge per-run windows that overlap so no HP tick (or hit) is counted twice.
export function mergeSpans(events, { includeEvent, kinds }) {
  const byRun = new Map();
  for (const e of events) {
    if (kinds && !kinds.includes(e.kind)) continue;
    if (!byRun.has(e.run)) byRun.set(e.run, []);
    byRun.get(e.run).push(includeEvent ? [e.idx, e.windowTo] : [e.idx + 1, e.windowTo]);
  }
  for (const [run, list] of byRun) {
    list.sort((a, b) => a[0] - b[0]);
    const out = [];
    for (const s of list) {
      if (out.length && s[0] <= out[out.length - 1][1]) out[out.length - 1][1] = Math.max(out[out.length - 1][1], s[1]);
      else out.push([...s]);
    }
    byRun.set(run, out);
  }
  return byRun;
}
export function mergedLoss(events, rowsOf, { includeEvent, kinds }) {
  let total = 0;
  for (const [run, list] of mergeSpans(events, { includeEvent, kinds })) {
    const rows = rowsOf.get(run) ?? [];
    for (const [a, b] of list) total += lossIn(rows, a, b);
  }
  return total;
}
export function mergedDealt(events, rowsOf, { includeEvent, kinds }) {
  let total = 0;
  for (const [run, list] of mergeSpans(events, { includeEvent, kinds })) {
    const rows = rowsOf.get(run) ?? [];
    for (const [a, b] of list) total += dealtIn(rows, a, b);
  }
  return total;
}
export function overlapShare(events, kinds) {
  const byRun = new Map();
  for (const e of events) {
    if (kinds && !kinds.includes(e.kind)) continue;
    if (!byRun.has(e.run)) byRun.set(e.run, []);
    byRun.get(e.run).push(e);
  }
  let win = 0, merged = 0;
  for (const [, es] of byRun) {
    const spans = es.map((e) => [e.idx, e.windowTo]).sort((a, b) => a[0] - b[0]);
    win += spans.length * (WINDOW + 1);
    const out = [];
    for (const s of spans) if (out.length && s[0] <= out[out.length - 1][1]) out[out.length - 1][1] = Math.max(out[out.length - 1][1], s[1]); else out.push([...s]);
    merged += out.reduce((a, [x, y]) => a + (y - x + 1), 0);
  }
  return win ? +(1 - merged / win).toFixed(3) : 0;
}

const mean = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN;
const median = (a) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const r1 = (x) => Number.isFinite(x) ? +x.toFixed(1) : null;
export { mean, median, r1, WINDOW, oldSwingBlockWorks };
