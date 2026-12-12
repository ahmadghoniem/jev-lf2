// Replay the key plan against the current threat's continuation. Fighter input
// links, movement and landing follow LWAh.ig/q3 in px.js; the boxes and speeds
// come from the same tables used to render the ask.
import { planAction } from '../src/executor/actions.mjs';
import { P4_KEYS as keys } from '../src/executor/keyboard.mjs';
import { doing } from '../src/state/arena.mjs';
import { BOT } from '../src/state/bot.mjs';
import { framesFor, headerFor, weapons } from '../src/lf2data/tables.mjs';
import { flight, moveThing, objectThing, spawnOf } from './engine-targets.mjs';

const WALK = [5, 6, 7, 8, 7, 6];
const RUN = [9, 10, 11, 10];
const GRAVITY = 1.7;
const GROUND = new Set([0, 1, 2]);
const WALK_PICKS = new Set(['close_distance', 'close_in', 'line_up']);
const ATTACK = new Map([['punch', 'normal'], ['shoot', 'normal'], ['run_attack', 'run'],
  ['dash_attack', 'dash'], ['jump_attack', 'jump']]);
export const hasProbePath = (option) => WALK_PICKS.has(option) || ATTACK.has(option)
  || ['run_in', 'run_out', 'jump_up', 'jump_over', 'jump_back'].includes(option);

const axis = (held, pos, neg) => Number(held.includes(pos)) - Number(held.includes(neg));
const friction = (v, by = 1) => Math.sign(v) * Math.max(0, Math.abs(v) - by);
const clamp = (value, low, high) => Math.max(low, Math.min(value, high));
const airFrame = (y) => y < 0 ? 212 : 0;
const hitBox = (i) => [0, 9, 15, 16].includes(i.kind) && i.injury > 0;
const facing = (dir) => dir > 0 ? 'right' : 'left';

function attackEntries(option, arena) {
  const mode = ATTACK.get(option);
  const held = arena.held;
  if (mode === 'normal') {
    if (held?.type === 1) return [20, 25];
    if (held?.type === 4) return [45];
    if (held?.type === 6) return [55];
    if (held) return [];
    const foe = arena.threats[0];
    // The engine may select a heavy punch when its pain-nearby reader is set.
    // The saved state does not carry that reader, so check that branch too.
    return doing(foe) === 'dizzy' && foe.gap <= 70 ? [60, 65, 70] : [60, 65];
  }
  if (mode === 'jump') return held ? (held.type === 1 ? [30] : []) : [80];
  if (mode === 'dash') return held ? (held.type === 1 ? [40] : []) : [90];
  if (mode === 'run') return held ? (held.type === 1 ? [45] : []) : [85];
  return [null];
}

function attackParts(result, sample, held, mode) {
  let frame = sample.frame;
  if (frame.itr.some(hitBox)) {
    result.strikes.push(sample);
  }
  const wp = held && frame.wpoint.find((point) => point.kind === 1 && point.attacking > 0);
  if (wp) {
    const weapon = framesFor(held.id)?.[wp.weaponact];
    const strength = weapons[held.id]?.attacks?.[mode];
    if (!weapon || !strength) return false;
    const { x, y } = spawnOf(sample, wp);
    frame = { ...weapon, itr: weapon.itr.filter((box) => box.kind === 5)
      .map((box) => ({ ...box, ...strength, kind: 0 })) };
    if (frame.itr.some(hitBox)) result.weapon.push({ ...sample, frame, x, y });
  }
  return true;
}

function replay(option, arena, profile, lastTick, foeAt, firstContact, entry, doubleDelay) {
  const { me, threats: [foe], held, stageWidth, stageDepth } = arena;
  const frames = framesFor(me.id), header = headerFor(me.name);
  const initial = frames?.[me.frame];
  const delay = arena.answerTicks;
  if (!initial || !header || !stageWidth || !Number.isInteger(delay) || me.hitFreeze > 0) {
    return { samples: [], parts: [], reason: 'fighter_motion_state_missing' };
  }
  const plan = planAction(option, { arena, profile, keys });
  const mode = ATTACK.get(option);
  if (mode && !frames[entry] || !plan) return { samples: [], parts: [], reason: 'attack_input_branch_unknown' };
  const result = { samples: [], parts: [], strikes: [], weapon: [], reason: null };
  const { top = -Infinity, bottom = Infinity } = stageDepth ?? {};
  const stageWalls = arena.walls ?? [];
  const speed = (key) => header[(held?.type === 2 ? 'heavy_' : '') + key];
  let x = me.x, y = me.y, z = me.z;
  let dir = me.facing === 'right' ? 1 : -1;
  let vx = initial.state === 1 ? dir * speed('walking_speed') :
    initial.state === 2 ? dir * speed('running_speed') :
    ((initial.dvx < 500 && initial.dvx) || 0) * dir;
  let vy = me.vy ?? 0, vz = 0;
  let frame = initial, waiting = me.waiting ?? 0, gait = 0;
  let cast = false, runAt = null, tappedAt = null;
  let previous = [];
  const atFrame = (n) => { frame = frames[n]; waiting = 0; };
  if (y < 0 || (initial.state === 4 && initial.id !== 212) || initial.state === 5) {
    result.reason = 'existing_air_path_unknown';
    return result;
  }
  // A grounded current pose can continue until the real plan can send its key.
  // Do not assume a recovering fighter can start the selected move immediately.
  for (let tick = 0; tick <= lastTick && frame; tick++) {
    const sample = { id: me.id, x: Math.trunc(x), y: Math.trunc(y), z: Math.trunc(z), frame, dir, tick };
    result.samples.push(sample);
    const targetPose = foeAt?.get(tick);
    const tx = targetPose?.x ?? foe.x, tz = targetPose?.z ?? foe.z;
    if (cast && (tick === tappedAt + 1 || waiting === 0)) {
      for (const op of frame.opoint) {
        if (op.kind === 2) continue;
        result.parts.push({ samples: flight(spawnOf(sample, op), tick, 0, stageWidth), thing: objectThing });
      }
    }
    if (cast && !attackParts(result, sample, held, mode)) {
      result.reason = 'held_weapon_attack_unknown';
      break;
    }
    if (tick === lastTick || firstContact?.(sample)) break;
    let out;
    if (tick >= delay && tappedAt == null) {
      const liveMe = { ...me, x, y, z, frame: frame.id, waiting, facing: facing(dir) };
      const liveFoe = { ...foe, x: tx, z: tz, dx: tx - x, dz: tz - z, gap: Math.abs(tx - x),
        zGap: Math.abs(tz - z), infront: (tx - x) * dir >= 0 };
      const walls = stageWalls.map((w) => ({ ...w, dx: w.x - x, dz: w.z - z }));
      out = plan.step({ ...arena, me: liveMe, threats: [liveFoe], walls }, { down: previous });
    }
    const hold = out?.tap?.length ? [...out.hold, ...out.tap] : out?.hold ?? [];
    const dx = axis(hold, keys.right, keys.left), dz = axis(hold, keys.down, keys.up);
    const grounded = y === 0;
    const before = frame.id;
    // q3 advances natural links, including the 210→211→212 jump launch.
    if (tick > 0 && ++waiting > frame.wait) {
      waiting = 0;
      const next = frame.next;
      if (next < 0) dir *= -1;
      if (next) atFrame(next === 999 ? airFrame(y) : Math.abs(next));
    }
    if (!frame) break;
    if (frame.id === 212 && before === 211) {
      vx = dx * header.jump_distance;
      vz = dz * header.jump_distancez;
      vy = header.jump_height;
    }
    const state = frame.state;
    if (GROUND.has(state) && grounded) {
      if (out?.run && state !== 2) runAt = tick + doubleDelay;
      if (runAt === tick || (state === 2 && (!dx || dx === sample.dir))) {
        if (runAt === tick) gait = 0;
        if (dx) dir = dx;
        const n = RUN[Math.floor(gait++ / header.running_frame_rate) % RUN.length];
        atFrame(held?.type === 2 ? n + 7 : n);
        vx = dir * speed('running_speed') / (dz ? 1.2 : 1);
        vz = dz * speed('running_speedz');
      } else if (state === 2) {
        atFrame(held?.type === 2 ? 19 : 218);
      } else if (dx || dz) {
        if (dx) dir = dx;
        const n = WALK[Math.floor(gait++ / header.walking_frame_rate) % WALK.length];
        atFrame(held?.type === 2 ? n + 7 : n);
        vx = dx * speed('walking_speed') / (dz ? 1.4 : 1);
        vz = dz * speed('walking_speedz');
      } else if (state === 1) atFrame(0);
      if (out?.tap?.includes(keys.jump)) {
        if (frame.state === 2) {
          atFrame(213);
          vx = dir * header.dash_distance;
          vz = dz * header.dash_distancez;
          vy = header.dash_height;
        } else atFrame(210);
      }
    }
    if (out?.tap?.includes(keys.attack)) {
      if (arena.items?.some((i) => i.pickable && Math.abs(i.x - x) <= 55 && Math.abs(i.z - z) <= BOT.HIT_Z)) {
        result.reason = 'attack_may_pick_up_item';
        break;
      }
      if ((mode === 'normal' && GROUND.has(frame.state)) || (mode === 'run' && frame.state === 2)
          || (mode === 'dash' && frame.state === 5) || (mode === 'jump' && frame.state === 4 && y < 0)) {
        atFrame(entry);
        cast = true;
        tappedAt = tick;
      } else {
        result.reason = 'attack_link_unknown';
        break;
      }
    }
    if (frame.dvx > 500) vx = frame.dvx - 550;
    else if (frame.dvx) vx = dir * Math.max(frame.dvx, vx * dir);
    if (frame.dvy > 500) vy = frame.dvy - 550;
    else vy += frame.dvy;
    if (frame.dvz > 500) vz = frame.dvz - 550;
    else if (frame.dvz && dz) vz = dz * frame.dvz;
    const nextX = clamp(x + vx, 0, stageWidth), nextZ = clamp(z + vz, top, bottom);
    if ((nextX !== x || nextZ !== z) && stageWalls.some((w) => !w.field
        && Math.abs(w.x - nextX) <= w.half + 15 && Math.abs(w.z - nextZ) <= w.zHalf + 6)) {
      result.reason = 'fighter_wall_path_unknown';
      break;
    }
    x = nextX;
    z = nextZ;
    y += vy;
    if (grounded) { vx = friction(vx); vz = friction(vz); }
    if (y < 0) vy += GRAVITY;
    else if (y > 0) {
      y = 0;
      vy = 0;
      vx /= 3;
      atFrame(frame.state === 4 ? 215 : 219);
    }
    if (cast && GROUND.has(frame.state) && frame.id !== entry) cast = false;
    previous = hold;
  }
  if (!frame) result.reason ??= 'fighter_frame_link_unknown';
  const move = { entry };
  if (result.strikes.length) {
    result.parts.push({ samples: result.strikes, thing: (s) => moveThing(s, move, s.frame.itr.find(hitBox)) });
  }
  if (result.weapon.length) {
    result.parts.push({ samples: result.weapon,
      thing: (s) => moveThing(s, move, s.frame.itr.find(hitBox), held.id) });
  }
  return result;
}

export function probePaths(option, arena, profile, lastTick, foeAt, firstContact) {
  const entries = attackEntries(option, arena);
  if (!entries.length) return [{ samples: [], parts: [], reason: 'held_weapon_attack_unknown' }];
  // quickDouble dispatches both keydown events together. On a game update
  // boundary the first may produce a walking frame before the run starts.
  const starts = ['run_in', 'run_out', 'run_attack', 'dash_attack'].includes(option) ? [0, 1] : [0];
  return entries.flatMap((entry) => starts.map((delay) =>
    replay(option, arena, profile, lastTick, foeAt, firstContact, entry, delay)));
}
