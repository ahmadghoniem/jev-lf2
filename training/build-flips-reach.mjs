// build-flips-reach.mjs — the `melee_out_of_reach` can't-work pair family (council lf2-reach round 1, all seats;
// owner 12-12: "2. is off the table", "seems like 5. is the fix for that").
//
// The lesson: a no-travel melee move (punch, the heavy punch, and a standing special whose own travel is a few
// pixels) that is on the menu and, started now, touches nothing over its whole hit window, is worse than the same
// move started when the enemy is inside its reach. The label is the GAME's hit-box miss — the move's own frame
// chain replayed at the cast position against a bound on every approach over the keys' delay and hit window
// on a clean lane (AGENTS.md rule 4).
//
// The jump attack (`j+a`, the frame chain the menu's `jump_attack` option starts) is tested like the other
// no-travel melee moves (L17, cc06fbb5 12-16/17): it is NOT, like the run and dash attacks, a move whose own
// travel carries the swing into the foe, so a jump attack started far away is a real can't-work pick. It is the
// only tested move that may be started from the air (the air menu offers it in a plain jump's time in the air,
// `airAttackOptions`), so an air moment (state 4, y<0) is admitted for it and only for it.
//
// Each pair is two REAL moments of one saved game (no fabricated positions):
//   A (works): the same fighter, same game, on the enemy's line, at least 25 px INSIDE the tested move's contact
//              reach; the frame replay proves a damaging box touches the logged body.
//   B (fails): a real far moment (at least 25 px outside the reach) or a real off-line moment (25 px beyond
//              the move's z reach); every damaging box misses every enemy position in the approach bound.
//
// The menu changes across the reach line (run_in, close_in, jump_back, line_up), so the sides may differ by THOSE
// movement options only; `shared_options` records the names both sides offer and each pair carries a `margin`
// receipt {kind: "reach", line, works, fails, closure_bound}. Everything else — the tested move's own text, the
// instructions — must match or the pair is dropped. No teaching by absence (rule 5): the A side keeps the move up,
// and the report counts pairs per move and fighter.
//
// Raises and lowers: the punch, heavy punch and standing special rows lower the move on B and raise it on A (its boxes prove a touch there).
// The jump attack rows are `bad_only`: they lower it on B and raise nothing (12-30; praising it up close took it from 1% to 23% there, F68).
//
// Second family, `move_never_touches` (L4, 12-30), one lesson for every special that carries him along a fixed path, and for Firen's
// explosion (it hits only around him). Always `bad_only`: it lowers the move on B and raises nothing.
//   B (fails): a saved moment, the enemy up, on our line and on camera. The whole move (training/carried-moves.mjs, checked against
//              the logged casts) misses him by SPARE on every tick: if he stays where he is, if he goes on as he was going, and on the
//              way he really went in the saved game; started 1 to 5 ticks after the answer, 10 to either side, in any depth. Too far, and
//              flying past or over him from too near (Rudolf's leap), are both misses.
//   A (works): a saved moment of the same fighter and move where the same replay touches him in all three cases. The two distances
//              share their last two digits, or differ by 2 at most within the same ten, so the hundreds decide (F66).
// Both boards have the MP and HP for the move with the margin, and match in our stance, in whether he faces us and in what he is busy with
// (one of the three may differ where nothing better is left), or he would learn those instead of the distance. Left out: run and dash attacks, homing shots, teleports, grabs, the
// moves whose length depends on his MP (fire run, whirlwind kick) and the ones steered in depth (dash sword, tiger dash). Davis's and Deep's
// leaps find no working board: struck at once, as our keys do, Davis's passes over a standing enemy, and Deep's never held in all cases.
//
// Third family, `leap_at_jumper` (L15, 12-30): the leap that strikes on the way up (Davis, Deep) at an enemy who jumped by himself. It
// raises the leap on A and lowers it on B. Davis's hit 42 of 53 of those and Deep's 32 of 48 in October and November, against 3 of
// 24 at a standing enemy, and the model never picks it there.
//   A (works): the enemy in his own jump, and the replay touches him on his logged path and on the free fall of his jump, started 1 or 2
//              ticks after the answer. On logged leaps that verdict was right in 30 of 31 for Davis and 18 of 27 for Deep
//              (scratch/final-1230/reach-leaphits.mjs).
//   B (fails): the same kind of moment, missed by SPARE on both, started 1 to 5 ticks after. Our stance is the same on both and the distances share
//              their tens (too few works moments for the last digit as well). At most one works moment lies as near or as far as his, give or take SPARE:
//              inside that span only his drift decides, and the question doesn't show it.
//
// Run: BUILD_DIR=<dir> node --max-old-space-size=6144 training/build-flips-reach.mjs \
//        --split training/split-final.json
// Outputs flips-train-reach.jsonl / flips-dev-reach.jsonl (all three families) and flips-reach-report.json in BUILD_DIR.

import { drawnStop } from './stop-draw.mjs';
import { fileURLToPath as repoPath } from 'node:url';
const REPO = repoPath(new URL('../', import.meta.url)).split(String.fromCharCode(92)).join('/').replace(/[/]$/, '');
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { savedArena } from './history.mjs';
import { BODY_HALF } from '../src/lf2data/frames.mjs';

const H = new URL('../src', import.meta.url).href;
const { offer, studentPolicy } = await import(`${H}/executor/policies.mjs`);
const { semanticState, doing, resetFrameMemory, enemyHitWindow, louisArmoured } = await import(`${H}/state/arena.mjs`);
const { studentCopy, withoutSaid, TAUGHT } = await import(`${H}/state/student.mjs`);
const { profileFor, framesFor, headerFor, index } = await import(`${H}/lf2data/tables.mjs`);
const { contactReach, damagingItr, drainFrames } = await import(`${H}/lf2data/frames.mjs`);
const { sampleOf, contacts } = await import('./engine-targets.mjs');
const { BOT, LINE_Z } = await import(`${H}/state/bot.mjs`);
import { carriedPath, touches } from './carried-moves.mjs';
import { HP_MARGIN, MP_MARGIN } from './pair-margins.mjs';
import { createUseLedger, rotatePartners, momentKey, boardRefs } from './flip-partners.mjs';
import { keptOut, overnight, runOrder } from './kept-out.mjs';

const arg = (k, d = null) => {
  const i = process.argv.indexOf(`--${k}`);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : d;
};
const SMOKE = process.argv.includes('--smoke');
const MAX_RUNS = Number(arg('max-runs', SMOKE ? 60 : 0));
const BUILD_DIR = (process.env.BUILD_DIR || `${REPO}/training/data-t5`).replace(/\\/g, '/');
const SPLIT_PATH = arg('split', `${REPO}/training/split-final.json`).replace(/\\/g, '/');
const split = JSON.parse(readFileSync(SPLIT_PATH, 'utf8'));
const VAL_RUNS = new Set(split.val ?? []);
const SEALED_RUNS = keptOut(split);
// The retired counterfactual test's 129 games are released to train (owner 12-19, L25).
const RUNS_DIR = `${REPO}/runs`;

const TARGETS = SMOKE ? { train: 60, dev: 16 } : { train: 200, dev: 40 };
const MAX_PER_RUN = 5;
const MIN_TICK_GAP = 25;
const MOVEMENT_ALLOW = new Set(['run_in', 'close_in', 'jump_back', 'line_up']);
const REACH_MARGIN = 25;         // seats: at least 25 px inside and outside the move's contact reach
const MAX_MOVE_TRAVEL = 30;      // a no-travel melee move: a few px of its own travel at most
const MIN_KEEP_OPTIONS = 2;

// How many pairs a move gets at most. In 192 t9 games he picked Rudolf's leap 100 times where it can't touch, the many punch 31, the
// turning kick 27, and every other carrying move at most 3 (scratch/final-1230/reach-wasted.py). The explosion is the owner's (12-30).
const CARRY_TARGETS = { train: 55, dev: 14 }, LEAP_TARGETS = { train: 15, dev: 4 }, CARRY_PER_RUN = { train: 2, dev: 3 }, WORKS_PER_RUN = 4;
const CARRY_SHARE = { 'Rudolf:special_leap_attack': { train: 15, dev: 4 }, 'Firen:special_explosion': { train: 12, dev: 3 },
  'Davis:special_many_punch': { train: 13, dev: 4 }, 'Woody:special_turning_kick': { train: 13, dev: 4 } }, OTHER_SHARE = { train: 4, dev: 2 };
const SPARE = 25;
const INSIDE = 10;                           // a touch counts on the works board with the hit boxes this much smaller: 125 of 142 such replays were logged hits
const START_AFTER = [1, 2, 3, 4, 5];         // ticks from the answer to the move's first tick (saved casts: mostly 1 to 5, half at 1 or 2)
const USUAL_START = 3, JUMPER_START = 2;     // the works board has to hold up to here; a jumping enemy moves too fast for more
const START_SHIFT = [-10, 0, 10];            // how far he moves himself in between
const LATE_ATTACK = 1;                       // our second Attack comes at once or a tick later (721 of 731 logged leaps that struck)
const GRAVITY = 1.7;

const label = (move) => (move.name ?? `${move.input}_${move.entry}`).replace(/[^a-z0-9_]+/gi, '_');

// The tested moves: melee, no weapon, no shield, no form, no leap, no dash/run/jump input, and at most a few px
// of its own travel. A move that carries you (run, dash, leap, held charge, grab, ball hit) is out of the family.
const testedKeys = new Map();   // fighter -> Set of option keys
function testedMoves(profile) {
  if (testedKeys.has(profile.name)) return testedKeys.get(profile.name);
  const out = [];
  const seen = new Set();
  for (const m of profile.moves ?? []) {
    if (m.kind !== 'melee' || m.needsWeapon || m.shield || m.form || m.leaps || m.followUp) continue;
    // The run and dash attacks carry their swing into the foe (their own travel is the point); the jump attack
    // goes straight up from where you stand, so it is tested (L17).
    if (['dash+a', 'run+a'].includes(m.input)) continue;
    if (m.name === 'super_punch') continue;   // never its own menu key: the punch option swaps to it when the enemy is open
    if (Math.abs(m.travel ?? 0) > MAX_MOVE_TRAVEL) continue;
    const key = m.category === 'special' ? `special_${label(m)}` : label(m);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  testedKeys.set(profile.name, out);
  return out;
}

// Specials that hit by carrying him along a fixed path (not steered in depth: state 301, or a frame with its own `dvz`), or by the fire they set off around him, by the move tables.
const carryingKeys = new Map();
function carryingMoves(profile) {
  if (!carryingKeys.has(profile.name)) {
    const frames = framesFor(profileNameId(profile.name));
    const steered = (m) => { for (let id = m.entry, seen = new Set(); frames[id] && !seen.has(id); id = frames[id].next) { seen.add(id); if (frames[id].state === 301 || frames[id].dvz) return true; } return false; };
    carryingKeys.set(profile.name, (profile.moves ?? []).filter((m) => m.category === 'special' && !m.needsWeapon && !m.shield
      && (m.form === 'burst' || (m.kind === 'melee' && !m.form && (m.leaps || Math.abs(m.travel ?? 0) > MAX_MOVE_TRAVEL)
        && !drainFrames(frames).has(m.entry) && !steered(m)))));
  }
  return carryingKeys.get(profile.name);
}

// The exact move the menu offered under this key. The menu dedupes plain melee by
// `${name}/${input}` and prefers the basic entry, so a fighter with two moves sharing a
// name (John has two `punch` entries) resolves to the basic one; specials get the
// category prefix.
function moveForOptionKey(profile, key) {
  const moves = profile.moves ?? [];
  if (key.startsWith('special_')) {
    return moves.find((m) => m.category === 'special' && `special_${label(m)}` === key) ?? null;
  }
  const plain = moves.filter((m) => m.category !== 'special' && !m.needsWeapon && label(m) === key);
  return plain.find((m) => m.entry === profile.basicAttack?.entry) ?? plain[0] ?? null;
}

const _idsByName = new Map();
function profileNameId(name) {
  if (!_idsByName.has(name)) {
    const row = index.find((r) => r.type === 0 && r.character?.toLowerCase() === name?.toLowerCase());
    _idsByName.set(name, row ? row.id : null);
  }
  return _idsByName.get(name);
}

// ---- frame-chain replay: the game's own boxes over the whole hit window ----
// Walk the move from its entry, carrying its own (tiny) travel in the facing frame, and at every tick test the
// damaging boxes against the supplied contact test. Mirrors engine-targets.firstFrame's
// offset handling (offset accumulates the raw frame dvx, then x = me.x + dir * offset).
function replayChain(meId, move, me, dir, canContact, delay) {
  const frames = framesFor(meId);
  if (!frames?.[move.entry]) return { contacts: [], lastHitLocal: null };
  const out = [];
  let id = move.entry, local = 0, offset = 0, vx = 0;
  let lastHitLocal = null;
  const seen = new Set();
  for (let hop = 0; hop < 40 && frames[id] && !seen.has(id); hop++) {
    const fr = frames[id];
    seen.add(id);
    if (Math.abs(fr.dvx ?? 0) < 500 && fr.dvx) vx = fr.dvx;
    for (let w = 0; w <= fr.wait; w++, local++) {
      const tick = delay + local;
      const sample = { id: meId, frame: fr, dir, x: me.x + dir * offset, y: me.y ?? 0, z: me.z, tick };
      const hits = damagingItr(fr);
      if (hits.length) {
        lastHitLocal = local;
        if (canContact(sample, hits)) out.push({ tick, local });
      }
      offset += vx;
    }
    const next = fr.next;
    if (typeof next !== 'number' || next <= 0 || next >= 999 || next === id) break;
    id = next;
  }
  return { contacts: out, lastHitLocal };
}

const approachByFighter = new Map();
function approachBound(foe) {
  if (!approachByFighter.has(foe.id)) {
    const header = headerFor(foe.name);
    const frames = Object.values(framesFor(foe.id) ?? {});
    // Teleports and transformations don't follow this fighter's speed and body bounds.
    const outsideModel = frames.some((fr) => [400, 401, 501].includes(fr.state));
    const speedFields = ['walking_speed', 'running_speed', 'jump_distance', 'dash_distance'];
    const bounded = header && speedFields.every((key) => Number.isFinite(header[key]) && Number.isFinite(header[key + 'z']));
    const velocity = (v) => Math.abs(v) < 500 ? Math.abs(v) : 0; // special reset values aren't speeds
    const bodies = frames.flatMap((fr) => (fr.bdy ?? []).map((box) => {
      const x = box.x - (fr.centerx ?? 0);
      return Math.max(Math.abs(x), Math.abs(x + box.w));
    }));
    approachByFighter.set(foe.id, bounded && !outsideModel && bodies.length ? {
      x: Math.max(...speedFields.map((key) => header[key]), header.rowing_distance ?? 0,
        ...frames.map((fr) => velocity(fr.dvx))),
      z: Math.max(...speedFields.map((key) => header[key + 'z']), ...frames.map((fr) => velocity(fr.dvz))),
      body: Math.max(...bodies),
    } : null);
  }
  return approachByFighter.get(foe.id);
}

// Independent signed intervals contain straight, diagonal, depth-only and stop-short
// approaches, including a change of pose or facing. Ignoring vertical separation
// and stage clamps can only keep more possible contacts in this rejection test.
function reachableContact(foe, bound, sample, hits) {
  const time = sample.tick + 1; // allow one tick for input/position sampling order
  const width = time * bound.x + bound.body + 1; // integer position reads
  const depth = time * bound.z + 1;
  return hits.some((hit) => {
    if (Math.abs(foe.z - sample.z) >= depth + (hit.zwidth || BOT.HIT_Z)) return false;
    const left = sample.x + sample.dir * (hit.x - (sample.frame.centerx ?? 0));
    const right = left + sample.dir * hit.w;
    return Math.min(left, right) < foe.x + width && Math.max(left, right) > foe.x - width;
  });
}

function buildStudentAsk(arena, character) {
  const profile = profileFor(character);
  resetFrameMemory();
  const a = { ...drawnStop(arena), nearest: arena.threats?.[0]?.gap ?? Infinity };
  const rawOptions = offer(a, profile);
  const policy = studentPolicy({ model: 'flips-reach', audience: 'cloud', readyInMs: () => 0 }, profile);
  const questions = policy.questions(rawOptions, a);
  const teacherState = semanticState({ arena: a, profile });
  const copy = studentCopy({ state: teacherState, questions: { action: questions.action }, arena: a });
  return { state: copy.state, instructions: copy.questions.action.instructions, options: copy.questions.action.criteria };
}

function diffObjectPaths(a, b, prefix = '') {
  const out = [];
  if (JSON.stringify(a) === JSON.stringify(b)) return out;
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      out.push(...diffObjectPaths(a[k], b[k], prefix ? `${prefix}.${k}` : k));
    }
    return out;
  }
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
    for (let i = 0; i < a.length; i++) out.push(...diffObjectPaths(a[i], b[i], `${prefix}[${i}]`));
    return out;
  }
  out.push(prefix);
  return out;
}

function computeAskDiff(A, B) {
  const paths = diffObjectPaths(A.state, B.state, 'state');
  if (withoutSaid(A.instructions) !== withoutSaid(B.instructions)) paths.push('instructions');
  for (const k of new Set([...Object.keys(A.options), ...Object.keys(B.options)])) {
    if (!(k in A.options) || !(k in B.options) || withoutSaid(A.options[k]) !== withoutSaid(B.options[k])) {
      paths.push(`options.${k}`);
    }
  }
  return paths.sort();
}

// ---- funnel (rule 8: nothing disappears silently) ----
const funnels = { train: {}, dev: {} };
const recordDrop = (splitName, reason, fighter) => {
  const f = (funnels[splitName].FAM ??= { entered: 0, considered: 0, pooled: 0, drops: {} });
  f.drops[reason] = (f.drops[reason] ?? 0) + 1;
};
const funnelInc = (splitName, stage) => {
  const f = (funnels[splitName].FAM ??= { entered: 0, considered: 0, pooled: 0, drops: {} });
  f[stage] = (f[stage] ?? 0) + 1;
};

// ---- run catalog ----
const runs = runOrder(readdirSync(RUNS_DIR).filter((d) => /^2026-/.test(d) && !SEALED_RUNS.has(d)));
const catalog = [];
for (const d of runs) {
  if (MAX_RUNS && catalog.length >= MAX_RUNS) break;
  const jf = `${RUNS_DIR}/${d}/judgements.jsonl`;
  if (!existsSync(jf)) continue;
  const mf = `${RUNS_DIR}/${d}/manifest.json`;
  let me = null, foe = null, assignedMe = null, assignedFoe = null;
  if (existsSync(mf)) {
    try {
      const m = JSON.parse(readFileSync(mf, 'utf8'));
      assignedMe = m.character ?? null;
      assignedFoe = m.vs ?? null;
      if (m.character) me = m.character;
    } catch {}
  }
  let text;
  try { text = readFileSync(jf, 'utf8').slice(0, 65536); } catch { continue; }
  if (!text.includes('"arena"')) continue;
  for (const l of text.split('\n')) {
    if (!l) continue;
    let j; try { j = JSON.parse(l); } catch { continue; }
    if (j.arena?.me && j.arena.threats?.length === 1) { me = j.arena.me.name; foe = j.arena.threats[0].name; break; }
  }
  if (!TAUGHT.has(me) || !TAUGHT.has(foe)) continue;
  const isMirror = assignedMe && assignedFoe ? assignedMe.toLowerCase() === assignedFoe.toLowerCase() : me.toLowerCase() === foe.toLowerCase();
  if (isMirror) continue;
  catalog.push({ run: d, me, foe });
}
console.error(`catalog: ${catalog.length} runs (max-runs=${MAX_RUNS || 'all'})`);

function loadMoments(run) {
  const out = [];
  const jf = `${RUNS_DIR}/${run}/judgements.jsonl`;
  let text;
  try { text = readFileSync(jf, 'utf8'); } catch { return out; }
  for (const line of text.split('\n')) {
    if (!line) continue;
    let j; try { j = JSON.parse(line); } catch { continue; }
    if (j.tick == null || !j.arena?.me) continue;
    const a = savedArena(run, j.arena, j.tick);
    const me = a?.me, t0 = a?.threats?.[0];
    if (!me || !t0) continue;
    if (!TAUGHT.has(me.name) || !TAUGHT.has(t0.name)) continue;
    if ((a.threats?.length ?? 0) !== 1) continue;
    if ((me.hp ?? 0) <= 0 || (t0.hp ?? 0) <= 0) continue;
    if (a.held) continue;                                     // hands empty: no weapon swing
    resetFrameMemory();
    const md = doing(me, a.held);
    // We can start a swing from the ground (neutral/walking); the jump attack may also be pressed in a plain
    // jump's time in the air (the air menu offers it), so those moments are kept and filtered per move below.
    const inAir = md === 'in_the_air' && (me.y ?? 0) < 0;
    if (md !== 'neutral' && md !== 'walking' && !inAir) continue;
    const startable = md === 'neutral' || md === 'walking';
    // clean lane: no interceptable ball, weapon or column on the line
    if ((a.energy ?? []).some((e) => e.hostile || (e.group != null && e.group !== me.team))) continue;
    if ((a.items ?? []).some((i) => i.inFlight || i.hostile)) continue;
    if ((a.walls ?? []).some((w) => w.field || w.breaks)) continue;
    const ew = enemyHitWindow(t0);
    if (ew.lying || ew.falling || ew.rising || (ew.hittableIn ?? 0) > 0) continue;
    if (Number.isFinite(t0.blink) && t0.blink < 0) continue;  // invisible
    if (!t0.infront) continue;
    if (!Number.isFinite(t0.gap) || t0.gap < BODY_HALF) continue;
    out.push({
      run, tick: j.tick, arena: a, me, t0,
      gap: t0.gap, dz: Math.abs(t0.zGap ?? 0), onLine: Math.abs(t0.zGap ?? 0) <= LINE_Z,
      doing: doing(t0), offScreen: t0.onScreen === false, inAir, startable,
      action: typeof j.action === 'string' ? j.action : null,
    });
  }
  return out;
}

// ---- move_never_touches and leap_at_jumper: the ways the enemy may go ----
// His logged places in one saved game, by tick. Older logs give his place relative to ours, and his height only while we stand.
const IN_THE_AIR = new Set([4, 5, 6, 12, 13, 18]);
function foeTrack(run, meId) {
  const out = new Map(), file = `${RUNS_DIR}/${run}/ticks.jsonl`;
  if (!existsSync(file)) return out;
  for (const l of readFileSync(file, 'utf8').split('\n')) {
    if (!l) continue;
    let t; try { t = JSON.parse(l); } catch { continue; }
    const e = t.threats?.[0], me = t.me; if (!me || !e || t.tick == null) continue;
    const ours = me.y ?? (IN_THE_AIR.has(framesFor(meId)[me.frame]?.state) ? null : 0);
    out.set(t.tick, { x: e.x ?? me.x + e.dx, y: e.y ?? (ours != null && Number.isFinite(e.dy) ? ours + e.dy : null), z: e.z ?? me.z + e.dz,
      frame: e.frame, facing: e.facing });
  }
  return out;
}

// Does the move touch him? `never`: missed by SPARE whatever he does; `always`: touched whatever he does; null: it depends.
function verdict(m, move, track) {
  const { me, t0, arena } = m, frames = framesFor(t0.id), mine = framesFor(me.id), stage = arena.stageWidth ?? Infinity;
  const toward = Math.sign(t0.x - me.x), facing = t0.facing === 'right' ? 1 : -1, jumping = frames?.[t0.frame]?.state === 4;
  if (!toward || !frames) return null;
  const at = track.get(m.tick), before = track.get(m.tick - (jumping ? 1 : 3));
  if (!at || !before) return null;
  const vx = Math.max(-20, Math.min(20, (at.x - before.x) / (jumping ? 1 : 3)));
  // The speed he falls with: the question's own field, or the last step of the log.
  const vy = !jumping ? 0 : t0.vy ?? (before.y == null ? null : t0.y - before.y + GRAVITY);
  if (vy == null) return null;
  const answer = Math.ceil(arena.answerTicks ?? 3), waits = move.followUp ? LATE_ATTACK : 0;
  const poses = [frames[0], frames[t0.frame]].filter((f) => f?.bdy?.length);
  const place = (frame, x, y) => ({ id: t0.id, frame, dir: facing, x: Math.min(Math.max(x, 0), stage), y, z: t0.z });
  const fallTicks = [];
  for (let y = t0.y ?? 0, v = vy, n = 0; jumping && y < 0 && n < 60; n++) { fallTicks.push(y); y += v; v += GRAVITY; }
  let never = true, always = !louisArmoured(t0);
  for (const after of START_AFTER) for (const shift of START_SHIFT) {
    const start = answer + after, run = (hold) => carriedPath(me.id, move.entry, { x: me.x + shift, z: me.z, dir: toward, hold, stageWidth: stage }).hitters;
    const real = (tick) => {
      const f = track.get(m.tick + start + tick), frame = f && frames[f.frame];
      if (!frame) return null;
      // Without a logged height he is where his jump puts him, as long as he is in it.
      const own = jumping && start + tick < fallTicks.length && (frame.state === 4 || frame.state === 3) ? fallTicks[start + tick] : null;
      return { id: t0.id, frame, dir: f.facing === 'right' ? 1 : -1, x: f.x, y: f.y ?? own ?? (IN_THE_AIR.has(frame.state) ? null : 0), z: f.z };
    };
    const fall = (tick) => { const n = start + tick, up = n < fallTicks.length; return place(up ? frames[t0.frame] : frames[0], t0.x + vx * Math.min(n, fallTicks.length), up ? fallTicks[n] : 0); };
    const goes = (speed) => poses.map((frame) => (tick) => place(frame, t0.x + speed * (start + tick), 0));
    const ways = jumping ? [fall] : [...goes(0), ...(Math.abs(vx) >= 1 ? goes(vx) : [])];
    for (let hold = 0; never && hold <= waits; hold++) {
      const hitters = run(hold), last = hitters.filter((h) => damagingItr(h.frame).length).at(-1)?.tick;
      if (last == null) { never = false; break; }
      // On our line whatever his depth; the log has to run to the move's last hit.
      const onLine = (way) => (tick) => { const f = way(tick); return f && { ...f, z: me.z }; };
      never = track.has(m.tick + start + last) && [...ways, real].every((way) => !touches(hitters, onLine(way), SPARE).length);
    }
    if (always && after <= (jumping ? JUMPER_START : USUAL_START) && !(jumping && shift)) {
      const hitters = run(0), known = (tick) => { const f = real(tick); return f?.y == null ? null : f; };
      always = [...ways, known].every((way) => touches(hitters, way, -INSIDE).length > 0);
    }
    if (!never && !always) return null;
  }
  return never ? 'never' : 'always';
}

const pools = { train: [], dev: [] };
const carryPools = { move_never_touches: { train: new Map(), dev: new Map() }, leap_at_jumper: { train: new Map(), dev: new Map() } };   // fighter:key -> { never: [], always: [] }
const carryFunnel = { train: {}, dev: {} };

let scannedTicks = 0;
for (const info of catalog) {
  const splitName = VAL_RUNS.has(info.run) ? 'dev' : 'train';
  if (TARGETS[splitName] === 0) continue;
  const moments = loadMoments(info.run);
  scannedTicks += moments.length;
  if (!moments.length) continue;
  const byFighter = new Map();
  for (const m of moments) {
    if (!byFighter.has(m.me.name)) byFighter.set(m.me.name, []);
    byFighter.get(m.me.name).push(m);
  }
  for (const [fighter, list] of byFighter) {
    const profile = profileFor(fighter);
    if (!profile) continue;
    const meId = profileNameId(fighter);
    let track = null;
    for (const move of carryingMoves(profile)) {
      const key = `special_${label(move)}`, id = `${fighter}:${key}`;
      for (const m of list) {
        const jumping = framesFor(m.t0.id)?.[m.t0.frame]?.state === 4 && (m.t0.y ?? 0) < 0;
        if (!m.startable || m.offScreen || !m.onLine || !Number.isFinite(m.me.mp) || !Number.isFinite(m.me.hp)) continue;
        if (jumping ? !move.followUp : (m.t0.y ?? 0) < 0) continue;
        const family = jumping ? 'leap_at_jumper' : 'move_never_touches', count = (k) => { const f = (carryFunnel[splitName][`${family} ${id}`] ??= {}); f[k] = (f[k] ?? 0) + 1; };
        if (m.me.mp < (move.mp ?? 0) + MP_MARGIN || (move.hpCost > 0 && m.me.hp < move.hpCost + HP_MARGIN + 1)) { count('too little MP or HP'); continue; }
        const v = verdict(m, move, track ??= foeTrack(info.run, meId));
        count(v ?? 'depends on him');
        if (!v) continue;
        const pool = carryPools[family][splitName];
        if (!pool.has(id)) pool.set(id, { fighter, key, move, never: [], always: [] });
        pool.get(id)[v].push(m);
        count(`${v} ${Math.min(500, 50 * Math.floor(m.gap / 50))}+`);
      }
    }
    for (const key of testedMoves(profile)) {
      const move = moveForOptionKey(profile, key);
      if (!move) continue;
      funnelInc(splitName, 'entered');
      // Startable from the ground for every tested move; the jump attack also from the air (the air menu).
      const airKey = key === 'jump_attack';
      const startableList = list.filter((m) => airKey ? (m.startable || m.inAir) : m.startable);
      // the tested move must be affordable on both sides, so reach is the only difference
      // An enemy off the camera is left out: only build-flips-offscreen.mjs may show that line on one board (F46, 12-26).
      const usable = startableList.filter((m) => !m.offScreen && ((move.mp ?? 0) === 0 || (Number.isFinite(m.me.mp) && m.me.mp >= move.mp + 25)));
      if (!usable.length) { recordDrop(splitName, 'move_unaffordable', fighter); continue; }
      const reach = contactReach(move);   // the number the menu prints; B still proves the full simulated boxes
      if (!Number.isFinite(reach) || reach <= 0) { recordDrop(splitName, 'no_reach', fighter); continue; }
      const near = [], far = [];
      for (const m of usable) {
        const delay = Number.isFinite(m.arena.answerTicks) ? Math.max(2, m.arena.answerTicks) : 2;
        const dir = m.me.facing === 'right' ? 1 : -1;
        const foeDir = m.t0.facing === 'right' ? 1 : -1;
        const standBody = sampleOf(m.t0, framesFor(m.t0.id)?.[m.t0.frame], foeDir);
        if (!standBody) { recordDrop(splitName, 'no_body_sample', fighter); continue; }
        const outX = m.gap >= reach + REACH_MARGIN;
        // A pair needs both sides startable the same way (ground vs air) so the menu and the move are the only
        // difference; the far partner keeps the same start pose as its near partner below.
        const outZ = m.dz >= BOT.HIT_Z + REACH_MARGIN;     // off line beyond the move's z reach
        const inX = m.gap <= reach - REACH_MARGIN;
        const onLine = m.onLine;
        if (onLine && inX) {
          // A (works): a real on-line moment inside the contact reach; the replay proves a body touch
          const rep = replayChain(meId, move, m.me, dir, (sample, hits) =>
            contacts(sample, standBody).some((hit) => hits.includes(hit)), delay);
          if (rep.contacts.length) near.push({ ...m, reach, delay, closure: 0, rep, bucket: 'in_reach' });
          else recordDrop(splitName, 'A_contact_not_confirmed', fighter);
        } else if (outX || outZ) {
          const bound = approachBound(m.t0);
          if (!bound) { recordDrop(splitName, 'B_unbounded_approach', fighter); continue; }
          const rep = replayChain(meId, move, m.me, dir, (sample, hits) =>
            reachableContact(m.t0, bound, sample, hits), delay);
          const closure = Math.ceil(bound.x * (delay + (rep.lastHitLocal ?? 0) + 1));
          if (rep.lastHitLocal != null && !rep.contacts.length) {
            far.push({ ...m, reach, delay, closure, rep, bound, bucket: bucketOf(m) });
          } else recordDrop(splitName, 'B_contact_possible', fighter);
        } else {
          recordDrop(splitName, 'gap_inside_margins', fighter);
        }
      }
      if (!near.length) { recordDrop(splitName, 'no_A_moment', fighter); continue; }
      if (!far.length) { recordDrop(splitName, 'no_B_moment', fighter); continue; }
      funnelInc(splitName, 'considered');
      // B supplies the unique pair ID; its whole ordered A candidate list rides along, so the
      // audit can try the next real near moment when one fails to render or audit (owner 12-12:
      // rotate unused partners, and only claim a moment once a pair for it is kept).
      // `near` is ordered by preference (same foe, then nearest tick).
      const perBucket = new Map();
      far.sort((a, b) => a.tick - b.tick);
      for (const B of far) {
        const cands = near
          .filter((A) => A.tick !== B.tick && A.inAir === B.inAir)
          .sort((x, y) => (x.t0.name === B.t0.name ? 0 : 1) - (y.t0.name === B.t0.name ? 0 : 1)
            || Math.abs(x.tick - B.tick) - Math.abs(y.tick - B.tick)
            || x.tick - y.tick);
        if (!cands.length) continue;
        const n = perBucket.get(B.bucket) ?? 0;
        if (n >= 10) continue;
        perBucket.set(B.bucket, n + 1);
        funnelInc(splitName, 'pooled');
        pools[splitName].push({ near: cands, B, key, move, fighter });
      }
    }
  }
}

// The B board's bucket, so the family includes far boards (200-1,400, where the stalls are), mid boards,
// near-outside boards, off-screen boards, and off-line boards, not only just-outside-reach.
function bucketOf(m) {
  if (!m.onLine) return 'offline';
  if (m.gap >= 360) return 'far';
  if (m.gap >= 150) return 'mid';
  return 'near_out';
}

// ---- audit: shared menu, tested-move text equal, movement-only option diff ----
function auditPair(key, A, B) {
  const setA = new Set(Object.keys(A.options)), setB = new Set(Object.keys(B.options));
  const nameDiff = [...setA].filter((k) => !setB.has(k)).concat([...setB].filter((k) => !setA.has(k)));
  const bad = nameDiff.filter((k) => !MOVEMENT_ALLOW.has(k));
  if (bad.length) return { ok: false, reason: `option_name_diff:${bad.join(',')}` };
  if (!setA.has(key) || !setB.has(key)) return { ok: false, reason: 'tested_move_missing' };
  if (withoutSaid(A.options[key]) !== withoutSaid(B.options[key])) return { ok: false, reason: 'tested_move_text_differs' };
  if (withoutSaid(A.instructions) !== withoutSaid(B.instructions)) return { ok: false, reason: 'instructions_diff' };
  const shared = [...setA].filter((k) => setB.has(k));
  if (shared.filter((k) => k !== key).length < MIN_KEEP_OPTIONS) return { ok: false, reason: 'too_few_shared_keep_options' };
  if (A.state.threats?.some((t) => 'special_moves' in t) || B.state.threats?.some((t) => 'special_moves' in t)) {
    return { ok: false, reason: 'special_moves_leaked' };
  }
  return { ok: true, shared, nameDiff };
}

const outRows = { train: [], dev: [] };
const diffPaths = {};
// Rotation report: how often the first real near partner was used, how many boards a pair had
// to pass over to render and audit, and how many near moments were actually claimed.
const rotation = { train: { pairs: 0, firstPartner: 0, triedPartners: 0, distinctA: 0 }, dev: { pairs: 0, firstPartner: 0, triedPartners: 0, distinctA: 0 } };
for (const splitName of ['train', 'dev']) {
  const aLedger = createUseLedger();
  for (const p of pools[splitName]) {
    const { near, B, key, move, fighter } = p;
    // Try the least-used real near moments first; a moment that fails to render or fails the menu
    // audit costs nothing and is not held (owner 12-12). The first partner only counts as "first"
    // when it is the pair's own preferred candidate and was still unused.
    const ordered = rotatePartners(near, aLedger);
    let kept = null, attempts = 0, failReason = null;
    for (const cand of ordered) {
      attempts++;
      let askA, askB;
      try { askA = buildStudentAsk(cand.arena, fighter); askB = buildStudentAsk(B.arena, fighter); }
      catch { failReason = 'render_error'; continue; }
      const chk = auditPair(key, askA, askB);
      if (!chk.ok) { failReason = chk.reason; continue; }
      kept = { A: cand, askA, askB, chk };
      break;
    }
    if (!kept) {
      recordDrop(splitName, ordered.length ? `no_auditable_A(${failReason ?? 'none'})` : 'no_near_partner', fighter);
      continue;
    }
    rotation[splitName].pairs++;
    rotation[splitName].triedPartners += attempts;
    // firstPartner: the pair's own preferred near moment was still unused (rotation did not
    // displace it) and passed on the first try, so no extra partner was needed.
    if (attempts === 1 && ordered[0] === near[0]) rotation[splitName].firstPartner++;
    // The pair passed; now claim the working near board and both boards in evidence.
    aLedger.claim(momentKey(kept.A));
    const { A, askA, askB, chk } = kept;
    const diff = computeAskDiff(askA, askB);
    const bucket = B.bucket;
    const row = {
      family: 'melee_out_of_reach',
      variant: 'close_vs_far',
      id: `${B.run}/${B.tick}`,
      run: B.run,
      names: { me: fighter, threats: [B.t0.name] },
      tested_move: key,
      ruled_out: [key],
      bad_side: 'B',
      ...(key === 'jump_attack' && { bad_only: true }),
      verification: 'frame_replay',
      shared_options: chk.shared,
      option_name_diff: chk.nameDiff,
      margin: { kind: 'reach', line: Math.round(B.reach), works: Math.round(A.gap), fails: Math.round(B.gap), closure_bound: B.closure },
      value_receipts: { works: `${A.run}/${A.tick}`, fails: `${B.run}/${B.tick}` },
      // Both complete boards, explicit for the selector worker's cross-family ownership check.
      boards: boardRefs(A, B),
      evidence: {
        run: B.run, a_tick: A.tick, b_tick: B.tick, a_run: A.run, foe: B.t0.name, bucket,
        a_gap: Math.round(A.gap), b_gap: Math.round(B.gap),
        a_doing: A.doing, b_doing: B.doing,
        effective_reach: Math.round(B.reach), keys_delay: B.delay,
        last_hit_local: B.rep.lastHitLocal, closure_bound: B.closure, foe_approach_bound: B.bound,
        replay: { a_contacts: A.rep.contacts.length, b_reachable_contacts: B.rep.contacts.length },
        b_off_screen: !!B.offScreen,
        a_air: !!A.inAir, b_air: !!B.inAir,
      },
      why: `${key} touches the enemy's body ${A.rep.contacts[0].local} ticks after the keys in A (tick ${A.tick}). In B (tick ${B.tick}), every damaging box misses throughout the key delay and hit window, even if the enemy moves up to ${B.bound.x} per tick along the stage and ${B.bound.z} in depth, changes pose, or stops short on either axis.${B.inAir ? ' B presses the jump attack in a plain jump\'s time in the air (the air menu), so the swing still catches only what is beside it.' : ''}`,
      A: askA, B: askB, diff,
    };
    outRows[splitName].push({ row, bucket, fighter, key });
    for (const pth of diff) diffPaths[pth] = (diffPaths[pth] ?? 0) + 1;
  }
  rotation[splitName].distinctA = aLedger.claimed();
}

// ---- balance: round-robin over (bucket, move, fighter) so no fighter or move dominates and every bucket
// (near-out, mid, far, off-screen, off-line) is represented; per-run cap and tick spacing ----
function balance(cands, target) {
  const byKey = new Map();
  for (const c of cands) {
    const k = `${c.bucket}|${c.key}|${c.fighter}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(c);
  }
  for (const list of byKey.values()) list.sort((a, b) => a.row.run.localeCompare(b.row.run) || a.row.evidence.b_tick - b.row.evidence.b_tick);
  // the key orders bucket first, so the round-robin gives every bucket its turn each pass
  const keys = [...byKey.keys()].sort();
  // two passes: the first keeps any one fighter from dominating (the seat rule), the
  // second drops that cap only if the pool is too thin to reach the target otherwise.
  for (const capPerFighter of [Math.ceil(target * 0.2), target]) {
    const picked = [], usedId = new Set(), runCount = new Map(), runTicks = new Map(), fighterCount = new Map();
    let progressed = true;
    const queues = new Map(keys.map((k) => [k, [...byKey.get(k)]]));
    while (picked.length < target && progressed) {
      progressed = false;
      for (const k of keys) {
        if (picked.length >= target) break;
        const list = queues.get(k);
        while (list.length) {
          const c = list.shift();
          const partner = momentKey(c.row.boards.A);
          if (usedId.has(c.row.id) || usedId.has(partner)) continue;
          if ((fighterCount.get(c.fighter) ?? 0) >= capPerFighter) continue;
          const rc = runCount.get(c.row.run) ?? 0;
          if (rc >= MAX_PER_RUN) continue;
          const ticks = runTicks.get(c.row.run) ?? [];
          if (ticks.some((t) => Math.abs(t - c.row.evidence.b_tick) < MIN_TICK_GAP)) continue;
          usedId.add(c.row.id);
          usedId.add(partner);
          runCount.set(c.row.run, rc + 1);
          ticks.push(c.row.evidence.b_tick);
          runTicks.set(c.row.run, ticks);
          fighterCount.set(c.fighter, (fighterCount.get(c.fighter) ?? 0) + 1);
          picked.push(c);
          progressed = true;
          break;
        }
      }
    }
    if (picked.length >= target) return picked;
    if (capPerFighter === target) return picked;   // final pass, give back what there is
  }
}

const selected = { train: balance(outRows.train, TARGETS.train), dev: balance(outRows.dev, TARGETS.dev) };

// ---- the two carried families: one pair a turn for every fighter's move, each time the kind of miss and the distance used least so far ----
const claimed = { train: new Set(), dev: new Set() }, carryPerRun = new Map();
for (const s of ['train', 'dev']) for (const c of selected[s]) { claimed[s].add(c.row.id); claimed[s].add(momentKey(c.row.boards.A)); }
function pickCarried(family, splitName, target, shareOf) {
  const used = claimed[splitName], rows = [], perRun = (m) => `${family}:${m.run}`;
  const pools = [...carryPools[family][splitName].values()].filter((p) => p.never.length && p.always.length)
    .map((p) => ({ ...p, n: 0, share: shareOf(`${p.fighter}:${p.key}`), seen: new Map(), hits: p.always.map((m) => m.gap).sort((a, b) => a - b) }));
  const bandOf = (p, m) => (m.gap <= p.hits.at(-1) ? 'too near' : `too far, ${100 * Math.floor(m.gap / 100)}`);
  // The same last two digits, or 1 or 2 apart within the same ten (anywhere in it for the leap); null otherwise.
  const apart = family === 'leap_at_jumper' ? 9 : 2;
  const digitsApart = (a, b) => { const x = Math.round(a.gap) % 100, y = Math.round(b.gap) % 100; return Math.floor(x / 10) === Math.floor(y / 10) && Math.abs(x - y) <= apart ? Math.abs(x - y) : null; };
  // What else could tell the two boards apart: our stance, whether he faces us, what he is busy with.
  const kinds = { walking: 'moves', running: 'moves', skidding: 'moves', rolling: 'moves', winding_up_attack: 'attacks', attacking: 'attacks', shooting: 'attacks', recovering: 'attacks' };
  const unlike = (A, B) => (doing(A.me) !== doing(B.me)) + ((A.me.facing === A.t0.facing) !== (B.me.facing === B.t0.facing)) + ((kinds[A.doing] ?? 'stands') !== (kinds[B.doing] ?? 'stands'));
  // Outside the span where the leap works on a jumping enemy, by SPARE.
  const worksAt = (p) => ['train', 'dev'].flatMap((n) => carryPools[family][n].get(`${p.fighter}:${p.key}`)?.always ?? []).map((m) => m.gap);
  const outside = (p, B) => family !== 'leap_at_jumper' || Math.min(worksAt(p).filter((g) => g <= B.gap + SPARE).length, worksAt(p).filter((g) => g >= B.gap - SPARE).length) <= 1;
  const room = (m, most = CARRY_PER_RUN[splitName]) => !used.has(momentKey(m)) && (carryPerRun.get(perRun(m)) ?? 0) < most;
  const nights = () => rows.filter((r) => overnight(r.run)).length;
  for (let grew = true; grew && rows.length < target;) {
    grew = false;
    for (const p of pools) {
      if (rows.length >= target) break;
      if (p.n >= p.share) continue;
      const times = (k) => p.seen.get(k) ?? 0;
      // Half of a move's pairs are too near where it can pass him, half too far, spread over the distances.
      const side = (m) => bandOf(p, m).slice(0, 8);
      const bads = p.never.filter((B) => room(B) && outside(p, B) && (!overnight(B.run) || nights() < target / 5))
        .sort((a, b) => times(side(a)) - times(side(b)) || times(bandOf(p, a)) - times(bandOf(p, b)) || times(a.t0.name) - times(b.t0.name) || overnight(a.run) - overnight(b.run) || a.run.localeCompare(b.run) || a.tick - b.tick);
      for (const [B, most] of [0, 1].flatMap((n) => bads.map((x) => [x, n]))) {
        if (B.failed?.has(`${p.key} ${most}`)) continue;
        const goods = p.always.filter((A) => room(A, WORKS_PER_RUN) && digitsApart(A, B) != null && unlike(A, B) === most && (family !== 'leap_at_jumper' || doing(A.me) === doing(B.me))
          && (A.run !== B.run || Math.abs(A.tick - B.tick) >= 60))
          .sort((x, y) => digitsApart(x, B) - digitsApart(y, B) || (x.doing !== B.doing) - (y.doing !== B.doing) || (x.t0.name !== B.t0.name) - (y.t0.name !== B.t0.name)
            || Math.abs(x.me.mp - B.me.mp) - Math.abs(y.me.mp - B.me.mp));
        let made = null;
        for (const A of goods.slice(0, 12)) {
          let askA, askB; try { askA = buildStudentAsk(A.arena, p.fighter); askB = buildStudentAsk(B.arena, p.fighter); } catch { continue; }
          const chk = auditPair(p.key, askA, askB);
          if (!chk.ok) { const f = (carryFunnel[splitName][`${family} ${p.fighter}:${p.key}`] ??= {}); f[chk.reason] = (f[chk.reason] ?? 0) + 1; continue; }
          made = { A, askA, askB, chk }; break;
        }
        if (!made) { (B.failed ??= new Set()).add(`${p.key} ${most}`); continue; }
        const { A, askA, askB, chk } = made, band = bandOf(p, B), leap = family === 'leap_at_jumper';
        const ways = leap ? 'on his logged path and on the fall of his jump' : 'if he stays, if he goes on as he was going, and on the way he really went in the saved game';
        rows.push({
          family, id: `${B.run}/${B.tick}`, run: B.run, names: { me: p.fighter, threats: [B.t0.name] },
          tested_move: p.key, ruled_out: [p.key], bad_side: 'B', ...(!leap && { bad_only: true }), verification: 'frame_replay',
          shared_options: chk.shared, option_name_diff: chk.nameDiff, boards: boardRefs(A, B),
          value_receipts: { works: `${A.run}/${A.tick}`, fails: `${B.run}/${B.tick}` },
          evidence: { run: B.run, a_tick: A.tick, b_tick: B.tick, a_run: A.run, foe: B.t0.name, a_foe: A.t0.name, bucket: band, a_gap: Math.round(A.gap), b_gap: Math.round(B.gap),
            a_mp: Math.round(A.me.mp), b_mp: Math.round(B.me.mp), a_doing: A.doing, b_doing: B.doing, digits_apart: digitsApart(A, B), unlike: most, spare: SPARE, starts_after: START_AFTER },
          why: `Started now, ${p.key} misses him by ${SPARE} or more on every tick (${Math.round(B.gap)} away, ${band}): ${ways}. At ${Math.round(A.gap)} away (A) it touches him in all of these cases.`,
          A: askA, B: askB, diff: computeAskDiff(askA, askB),
        });
        for (const m of [A, B]) { used.add(momentKey(m)); carryPerRun.set(perRun(m), (carryPerRun.get(perRun(m)) ?? 0) + 1); }
        for (const k of [band, side(B), B.t0.name]) p.seen.set(k, times(k) + 1);
        p.n++; grew = true; break;
      }
    }
  }
  return rows;
}
const carried = {};
for (const s of ['train', 'dev']) {
  const leaps = pickCarried('leap_at_jumper', s, LEAP_TARGETS[s], () => LEAP_TARGETS[s]);
  carried[s] = { leap_at_jumper: leaps, move_never_touches: pickCarried('move_never_touches', s, CARRY_TARGETS[s], (id) => (CARRY_SHARE[id] ?? OTHER_SHARE)[s]) };
}
for (const s of ['train', 'dev']) {
  const f = (funnels[s].FAM ??= { entered: 0, considered: 0, pooled: 0, drops: {} });
  f.kept = selected[s].length;
}
const trainRows = selected.train.map((c) => c.row);
const devRows = selected.dev.map((c) => c.row);

mkdirSync(BUILD_DIR, { recursive: true });
for (const [name, rows] of [['train', [...trainRows, ...Object.values(carried.train).flat()]], ['dev', [...devRows, ...Object.values(carried.dev).flat()]]]) {
  writeFileSync(`${BUILD_DIR}/flips-${name}-reach.jsonl`, rows.map((r) => `${JSON.stringify(r)}\n`).join(''), 'utf8');
}

const summarize = (rows) => {
  const byMove = {}, byFighter = {}, byBucket = {}, byRun = new Set();
  let aMin = Infinity, aMax = -Infinity, bMin = Infinity, bMax = -Infinity;
  for (const r of rows) {
    byMove[r.tested_move] = (byMove[r.tested_move] ?? 0) + 1;
    byFighter[r.names.me] = (byFighter[r.names.me] ?? 0) + 1;
    byBucket[r.evidence.bucket] = (byBucket[r.evidence.bucket] ?? 0) + 1;
    byRun.add(r.run);
    aMin = Math.min(aMin, r.evidence.a_gap); aMax = Math.max(aMax, r.evidence.a_gap);
    bMin = Math.min(bMin, r.evidence.b_gap); bMax = Math.max(bMax, r.evidence.b_gap);
  }
  return { pairs: rows.length, distinctRuns: byRun.size, byMove, byFighter, byBucket,
    aGapRange: rows.length ? [aMin, aMax] : null, bGapRange: rows.length ? [bMin, bMax] : null };
};

const coverage = {};
for (const r of [...trainRows, ...devRows]) {
  const m = (coverage[r.tested_move] ??= { total: 0, byFighter: {} });
  m.total++;
  m.byFighter[r.names.me] = (m.byFighter[r.names.me] ?? 0) + 1;
}

const report = {
  family: 'melee_out_of_reach',
  split: SPLIT_PATH,
  outputs: { train: `${BUILD_DIR}/flips-train-reach.jsonl`, dev: `${BUILD_DIR}/flips-dev-reach.jsonl` },
  totals: { catalog: catalog.length, scannedTicks, trainPairs: trainRows.length, devPairs: devRows.length },
  funnel: { FAM: { train: funnels.train.FAM ?? {}, dev: funnels.dev.FAM ?? {} } },
  targets: TARGETS,
  train: summarize(trainRows),
  dev: summarize(devRows),
  rotation,
  coveragePerMove: coverage,
  diffPathCounts: Object.fromEntries(Object.entries(diffPaths).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))),
  ...Object.fromEntries(Object.keys(carryPools).map((f) => [f, { train: summarize(carried.train[f]), dev: summarize(carried.dev[f]) }])),
  carried_moments: carryFunnel,
};
writeFileSync(`${BUILD_DIR}/flips-reach-report.json`, JSON.stringify(report, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(report, null, 2));
