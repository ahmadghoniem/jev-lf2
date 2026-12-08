// Council lf2-r8 item 7: for saved off-lane, out-of-punch asks, report the first
// castable tick and the number of asks for steered run_in vs close_in vs line_up,
// plus Firen's MP saved by running onto the lane before lighting fire_run.
//
// Castable = gap <= punch contact and lane error <= 13 (the punch gate).
// Kinematic model (px.js, documented assumptions):
// - diagonal walk: vx = walking_speed / 1.4, vz = walking_speedz (no Z penalty)
// - diagonal run: vx = running_speed / 1.2 while steering, vz = running_speedz;
//   full running_speed once on the lane (|dz| <= 13; near the stop, steering to 3)
// - run_in brakes at meleeReach (punch contact) + RUN_SKID; the 6-tick skid covers
//   about RUN_SKID, landing at punch contact; anything left is walked
// - close_in stops at punch contact; line_up only changes depth (13 band), so on
//   these out-of-punch asks it aligns but never becomes castable on its own
// - asks = max(1, ceil(ticks / 3)): the model re-answers about every 3 ticks
// - Firen MP saved = loop drain (10 per 3 ticks) burned before lane entry by an
//   immediate fire_run, which a free run onto the lane avoids (75 entry paid in both)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { profileFor, headerFor } from '../src/lf2data/tables.mjs';
import { meleeReach, attackReach, RUN_SKID } from '../src/state/bot.mjs';

const REASK_TICKS = 3;
const LINE_BAND = 13;
const FAR_GAP = 60;

function simRunIn(h, gap, dz, stop, contact) {
  let x = gap, z = dz, t = 0;
  while (t < 3000) {
    if (x <= contact && z <= LINE_BAND) return t;
    if (x <= stop) {
      t += 6;
      x -= RUN_SKID;
      return t + Math.max(
        x > contact ? Math.ceil((x - contact) / h.walking_speed) : 0,
        z > LINE_BAND ? Math.ceil((z - LINE_BAND) / h.walking_speedz) : 0);
    }
    const far = Math.abs(x) > stop + FAR_GAP;
    const steering = z > (far ? LINE_BAND : 3);
    x -= steering ? h.running_speed / 1.2 : h.running_speed;
    if (steering) z -= h.running_speedz;
    t++;
  }
  return t;
}

function simCloseIn(h, gap, dz, contact) {
  let x = gap, z = dz, t = 0;
  while (t < 3000) {
    if (x <= contact && z <= LINE_BAND) return t;
    const far = Math.abs(x) > contact + FAR_GAP;
    const steering = z > (far ? LINE_BAND : 3);
    if (x > contact) x -= steering ? h.walking_speed / 1.4 : h.walking_speed;
    if (steering) z -= h.walking_speedz;
    t++;
  }
  return t;
}

const simLineUp = (h, dz) => Math.max(0, Math.ceil((dz - LINE_BAND) / h.walking_speedz));

const asksFor = (t) => Math.max(1, Math.ceil(t / REASK_TICKS));

const manifest = readFileSync('runs/paired-t5-loop.jsonl', 'utf8')
  .trim().split('\n').map(JSON.parse).filter((r) => r.run && r.status === 0);

const rows = [];
for (const g of manifest) {
  for (const line of readFileSync(`runs/${g.run}/judgements.jsonl`, 'utf8').split('\n')) {
    if (!line) continue;
    const j = JSON.parse(line);
    const me = j.arena?.me, t0 = j.arena?.threats?.[0];
    if (!me || !t0 || !Number.isFinite(t0.dz) || !Number.isFinite(t0.gap)) continue;
    if (Math.abs(t0.dz) <= LINE_BAND) continue;
    let header, profile;
    try {
      header = headerFor(me.name);
      profile = profileFor(me.name);
    } catch { continue; }
    if (!header?.walking_speed || !header?.running_speed) continue;
    const contact = attackReach(profile, null);
    if (!(t0.gap > contact)) continue;
    rows.push({ gap: t0.gap, dz: Math.abs(t0.dz), header, stop: meleeReach(profile) + RUN_SKID, contact,
                fighter: me.name });
  }
}
assert.ok(rows.length > 300, `expected hundreds of off-lane out-of-punch asks, got ${rows.length}`);

let tRun = 0, tClose = 0, tLine = 0, aRun = 0, aClose = 0, aLine = 0, winRun = 0, winClose = 0;
let firenSaved = 0, firenN = 0;
for (const r of rows) {
  const run = simRunIn(r.header, r.gap, r.dz, r.stop, r.contact);
  const close = simCloseIn(r.header, r.gap, r.dz, r.contact);
  const line = simLineUp(r.header, r.dz);
  tRun += run;
  tClose += close;
  tLine += line;
  aRun += asksFor(run);
  aClose += asksFor(close);
  aLine += asksFor(line);
  if (run <= close) winRun++;
  else winClose++;
  if (r.fighter === 'Firen') {
    const tEntry = Math.ceil(Math.max(0, r.dz - LINE_BAND) / r.header.running_speedz);
    firenSaved += 10 * Math.floor(tEntry / 3);
    firenN++;
  }
}
console.log(`off-lane out-of-punch asks: ${rows.length}`);
console.log('option    mean first-castable-tick   mean asks   wins (of the two closers)');
console.log(`run_in   ${String((tRun / rows.length).toFixed(1)).padStart(10)}${String((aRun / rows.length).toFixed(2)).padStart(16)}${String(winRun).padStart(9)}`);
console.log(`close_in ${String((tClose / rows.length).toFixed(1)).padStart(10)}${String((aClose / rows.length).toFixed(2)).padStart(16)}${String(winClose).padStart(9)}`);
console.log(`line_up aligns in ${(tLine / rows.length).toFixed(1)} ticks (${(aLine / rows.length).toFixed(2)} asks) but never closes distance on these asks`);
if (firenN) console.log(`Firen MP saved by running onto the lane first: ${(firenSaved / firenN).toFixed(1)} mean over ${firenN} asks`);

// 10-fighter grid sanity: dx in {120, 200, 300}, dz in {20, 40, 60}.
const fighters = ['Henry', 'Woody', 'Davis', 'Louis', 'Firen', 'Freeze', 'Dennis', 'Deep', 'John', 'Rudolf'];
const grid = { run_in: 0, close_in: 0, line_up: 0 };
let gridN = 0;
for (const name of fighters) {
  const h = headerFor(name);
  const p = profileFor(name);
  const stop = meleeReach(p) + RUN_SKID;
  const contact = attackReach(p, null);
  for (const dx of [120, 200, 300]) for (const dz of [20, 40, 60]) {
    if (!(dx > contact)) continue;
    grid.run_in += simRunIn(h, dx, dz, stop, contact);
    grid.close_in += simCloseIn(h, dx, dz, contact);
    grid.line_up += simLineUp(h, dz);
    gridN++;
  }
}
console.log(`grid means over ${gridN} starts: run_in ${(grid.run_in / gridN).toFixed(1)}, close_in ${(grid.close_in / gridN).toFixed(1)}, line_up aligns in ${(grid.line_up / gridN).toFixed(1)}`);
