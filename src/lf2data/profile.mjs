
import { readFileSync } from 'node:fs';
import { damagingItr, reachOfFrame, lifeTicks, BODY_HALF, OBJECT_HP } from './frames.mjs';
import { renameLink, renameMove } from './move-names.mjs';

const HIT_GAPS = JSON.parse(readFileSync(new URL('./hit-gaps.json', import.meta.url), 'utf8'));

const RANGE_BUCKETS = [
  { name: 'touching', max: 40 },
  { name: 'melee', max: 110 },
  { name: 'one_step', max: 220 },
  { name: 'one_dash', max: 420 },
  { name: 'far', max: Infinity },
];

export const bucketRange = (d) => RANGE_BUCKETS.find((b) => Math.abs(d) <= b.max).name;

const DAMAGE_TIERS = [
  { name: 'chip', max: 20 },
  { name: 'light', max: 40 },
  { name: 'solid', max: 60 },
  { name: 'heavy', max: 90 },
  { name: 'huge', max: Infinity },
];

const tierDamage = (n) => DAMAGE_TIERS.find((t) => n <= t.max).name;

const tierMp = (mp) =>
  mp === 0 ? 'free' : mp <= 50 ? 'cheap' : mp <= 150 ? 'moderate' : mp <= 300 ? 'expensive' : 'all_in';

const BASIC_ATTACKS = {
  60: { input: 'a', label: 'punch' },
  65: { input: 'a', label: 'punch' },
  70: { input: 'a', label: 'super_punch' },
  80: { input: 'j+a', label: 'jump_attack' },
  85: { input: 'run+a', label: 'run_attack' },
  90: { input: 'dash+a', label: 'dash_attack' },
};


const reachOf = (frame) => Math.round(Math.max(0, reachOfFrame(frame)));
const centreOf = (frame) => frame.centerx;

function inspectMove(frames, entryId, isProjectile, maxDepth = 24) {
  let id = entryId;
  let ticks = 0;
  let hitTicks = 0;
  let mp = 0;
  let hpCost = 0;
  let allowedWhenShort = false;
  let reach = 0;
  const spawns = [];
  const visited = new Set();
  let injury = null;
  let fall = 0;
  let bdefend = 0;
  let landsOnFrame = null;
  let melee = null;
  let shot = false;

  for (let step = 0; step < maxDepth; step++) {
    const frame = frames.get(id);
    if (!frame || visited.has(id)) break;
    visited.add(id);
    if (typeof frame.mp === 'number' && mp === 0) {
      mp = Math.abs(frame.mp) % 1000;
      hpCost = 10 * Math.floor(Math.abs(frame.mp) / 1000);
      if (frame.mp < 0) allowedWhenShort = true;
    }

    for (const o of frame.opoint) {
      spawns.push({ oid: o.oid, action: o.action, dvx: o.dvx, dvy: o.dvy,
                    count: o.facing >= 10 ? Math.floor(o.facing / 10) : 1,
                    ahead: Math.round(o.x - centreOf(frame)),
                    flipped: o.facing % 2 === 1 });
    }
    const hit = damagingItr(frame)[0];
    if (hit && !melee) {
      melee = { mp, hpCost, allowedWhenShort, startupTicks: ticks, hitTicks, reach: Math.max(reach, reachOf(frame)),
                spawns: [...spawns], injury: hit.injury, fall: hit.fall, bdefend: hit.bdefend,
                landsOnFrame: id };
      if (spawns.some(isProjectile)) return melee;
    } else if (spawns.slice(melee ? melee.spawns.length : 0).some(isProjectile)) {
      landsOnFrame = id;
      shot = true;
      break;
    }

    ticks += typeof frame.wait === 'number' ? frame.wait : 0;
    hitTicks += (typeof frame.wait === 'number' ? frame.wait : 0) + 1;
    if (frame.next <= 0) break;
    id = frame.next;
  }
  if (melee && !shot) return melee;
  return { mp, hpCost, allowedWhenShort, startupTicks: ticks, hitTicks, reach, spawns, injury, fall, bdefend, landsOnFrame };
}

const HIT_PAUSE = 3, BLOCK_FREEZE = 5, FALL_DOWN = 60, GUARD_BREAK = 30, BREAKS_AT_ONCE = 60;
function strikeOf(chain) {
  const open = playStrike(chain, false);
  const blocked = playStrike(chain, true);
  const { each, ...rest } = open;
  let meter = 0, late = -1;
  for (let i = 0; i < each.length && late < 0; i++) {
    if (i > 0) meter = Math.max(0, meter - Math.max(0, each[i].at - each[i - 1].at - BLOCK_FREEZE));
    meter += each[i].bdefend ?? 0;
    if (meter > GUARD_BREAK || (each[i].bdefend ?? 0) > BREAKS_AT_ONCE) late = i;
  }
  return { ...rest,
           hitDamages: each.map((h) => h.injury),
           hitGuard: each.map((h) => h.bdefend),
           hitFalls: each.map((h) => h.fall),
           hitAt: each.map((h) => h.at),
           ...(each[0]?.bdefend <= 30 && late > 0 ? { breaksBlockAt: late + 1 } : {}),
           ...(blocked.hits !== open.hits ? { blockedHits: blocked.hits } : {}) };
}

// What a move that keeps hold of the enemy takes from it (Louis's throw out of a hold, frames 260-270): `injury` on a
// catching frame, by its size whichever its sign (px.js Rqv3), once a frame, plus `throwinjury` when it lands. Its hit
// boxes only touch others: a hit skips a held enemy while the catcher's frame has no `hurtable` (px.js IgUc). Null for
// a move that lets go.
function carriedDamage(chain) {
  const points = chain.flatMap((f) => (f.cpoint ?? []).filter((c) => c.kind === 1));
  if (!points.length || points.some((c) => c.hurtable)) return null;
  return points.reduce((s, c) => s + Math.abs(c.injury ?? 0) + Math.max(0, c.throwinjury ?? 0), 0) || null;
}

function playStrike(chain, blocked) {
  let x = 0, y = 0, vx = 0, vy = 0, tick = 0, frozen = 0, ready = 0, armed = 0, fall = 0, guard = 0, lastBlocked = null;
  let hits = 0, damage = 0, knocksDown = false, reach = 0, leaps = false, broke = !blocked;
  const each = [];
  for (const f of chain) {
    if (f.dvx > 500) vx = f.dvx - 550;
    else if (f.dvx > vx && f.dvx > 0) vx = f.dvx;
    else if (f.dvx < 0 && f.dvx < vx) vx = f.dvx;
    if (f.dvy) { vy = f.dvy; if (f.dvy < 0) leaps = true; }
    const it = damagingItr(f).reduce((a, b) => (!a || b.injury > a.injury ? b : a), null);
    for (let w = 0; w <= f.wait; w++, tick++) {
      const real = tick + frozen;
      if (it) reach = Math.max(reach, Math.round(x + it.x + it.w - centreOf(f)));
      if (it && !knocksDown && real >= ready && armed <= 0) {
        hits++;
        damage += it.injury;
        each.push({ injury: it.injury, bdefend: it.bdefend ?? 0, fall: it.fall || 20, at: real });
        if (!broke && (it.bdefend ?? 0) <= BREAKS_AT_ONCE) {
          if (lastBlocked != null) guard = Math.max(0, guard - Math.max(0, real - lastBlocked - BLOCK_FREEZE));
          guard += it.bdefend ?? 0;
          lastBlocked = real;
          if (guard > GUARD_BREAK) broke = true;
        } else {
          broke = true;
          fall += it.fall || 20;
          if (fall > FALL_DOWN) knocksDown = true;
        }
        if (it.vrest > 0) ready = real + Math.min(12, Math.max(4, it.vrest));
        armed = !it.vrest && (it.arest ?? 0) < 4 ? 4 : Math.min(it.arest ?? 0, 12);
        frozen += HIT_PAUSE;
      }
      if (armed > 0) armed--;
      x += vx;
      if (y < 0 || vy < 0) {
        y += vy;
        vy += 1.7;
        if (y >= 0) { y = 0; vy = 0; }
      } else vx = vx > 0 ? Math.max(0, vx - 1) : Math.min(0, vx + 1);
    }
  }
  return { hits, damage, knocksDown, reach, travel: Math.round(x), leaps, each };
}

const ENTRY_STATES = new Set([0, 1, 2, 7]);
const isEntryFrame = (frame) => ENTRY_STATES.has(frame.state);

const MEASURED_RANGE = { henry_arrow1: 450 };
const GRAVITY = 1.7;
const MEASURED_FLIGHT = { dennis_chase: 15 };

const HP_BELOW = { 6: { 300: 150 } };

export function buildProfile(name, frames, objects, id = null, header = null) {
  const spawnInfo = (s) => {
    const o = objects.get(s.oid);
    const info = { ...s, ...(o ?? {}), ...(o?.at?.(s.action) ?? {}) };
    if (o?.chasesAt?.(s.action)) info.homes = true;
    info.clash = o?.clashAt?.(s.action) ?? null;
    info.onFrozen = o?.frozenAt?.(s.action) ?? null;
    info.speed = Math.max(info.speed ?? 0, Math.abs(s.dvx)) || null;
    if (info.boxlessTicks == null && o?.leadAt) {
      const lead = o.leadAt(s.action);
      if (lead != null) info.boxlessTicks = lead;
    }
    if (info.homes && MEASURED_FLIGHT[o?.name]) info.flightTicks = MEASURED_FLIGHT[o.name];
    if (!(info.damage > 0) && o?.hiddenAt) {
      const hidden = o.hiddenAt(s.action);
      if (hidden) Object.assign(info, hidden, { range: null, falloff: null });
    }
    if (!(info.damage > 0) && o?.laidAt) {
      const laid = o.laidAt(s.action);
      if (laid) {
        const range = Math.round((s.ahead ?? 0) + laid.reach + BODY_HALF);
        Object.assign(info, { damage: laid.damage, fall: laid.fall, bdefend: laid.bdefend,
                              range, falloff: [{ to: range, injury: laid.damage }] });
      }
    }
    const peak = header?.jump_height ? header.jump_height ** 2 / (2 * GRAVITY) : null;
    if (s.dvy > 0 && peak && !info.falloff && info.damage > 0) {
      const t = (-s.dvy + Math.sqrt(s.dvy ** 2 + 2 * GRAVITY * peak)) / GRAVITY;
      info.range = Math.round((s.ahead ?? 0) + Math.abs(s.dvx ?? 0) * t + BODY_HALF);
      info.falloff = [{ to: info.range, injury: info.damage }];
    }
    const measured = MEASURED_RANGE[o?.name];
    if (measured && !info.falloff && info.damage > 0) {
      info.range = measured;
      info.falloff = [{ to: measured, injury: info.damage }];
    }
    if (info.life && !info.homes && info.range == null && info.damage > 0) {
      info.range = Math.round((s.ahead ?? 0) + info.life.travel + info.life.front + BODY_HALF);
      info.falloff = [{ to: info.range, injury: info.damage }];
    }
    const flies = Number.isFinite(info.speed) && info.speed ? info.speed : o?.at?.(s.action)?.speed;
    if (info.drift && !info.homes && info.range == null && info.damage > 0 && flies) {
      const ticks = Math.floor((ZWIDTH - 1) / Math.abs(info.drift));
      info.range = Math.round((s.ahead ?? 0) + flies * ticks + (info.hitFront ?? 0) + BODY_HALF);
      info.falloff = [{ to: info.range, injury: info.damage }];
    }
    if (!info.homes && info.range == null && info.damage > 0 && o?.placedAt) {
      const placed = o.placedAt(s.action, !!s.flipped);
      if (placed && placed.ticks < PLACED_TICKS) {
        const front = Math.round((s.ahead ?? 0) + placed.front + BODY_HALF);
        const back = Math.max(0, Math.round(placed.back - (s.ahead ?? 0) + BODY_HALF));
        Object.assign(info, { range: front, falloff: [{ to: front, injury: info.damage }],
                              area: { front, back, drifts: placed.travel > 0 } });
      }
    }
    return info;
  };
  const isProjectile = (s) => s.type !== 0 && s.damage > 0;
  const moves = [];
  // The versions of a move that start only out of a neck hold, a ground roll or a landing crouch, where the key leads
  // to a frame no normal stance opens (Deep's dash sword: 310 from a hold, 290 standing; Woody's tiger dash: 252 from
  // a crouch, 250 standing). They have their own price and hits, so
  // they get their own records, apart from `moves`: the menus of a free fighter never list them.
  const linkMoves = [];
  const seen = new Set();

  const entries = [];
  for (const frame of frames.values()) {
    if (!isEntryFrame(frame)) continue;
    for (const [input, target] of Object.entries(frame.transitions)) entries.push([input, target, 'special']);
  }
  for (const [id, basic] of Object.entries(BASIC_ATTACKS)) {
    if (frames.has(Number(id))) entries.push([basic.input, Number(id), 'basic', basic]);
  }
  const opened = new Set(entries.map(([, target]) => target));
  for (const frame of frames.values()) {
    if (!(frame.state === 9 && frame.name === 'catching') && frame.state !== 6 && !frame.name?.startsWith('crouch')) continue;
    for (const [input, to] of Object.entries(frame.transitions)) {
      const target = Math.abs(to);
      if (!opened.has(target)) entries.push([input, target, 'special', undefined, true]);
    }
  }

  {
    for (const [input, target, category, basic, link] of entries) {
      const key = `${input}:${target}`;
      if (seen.has(key)) continue;
      seen.add(key);

      let m = inspectMove(frames, target, (s) => isProjectile(spawnInfo(s)));
      let projectiles = m.spawns.map(spawnInfo).filter(isProjectile);
      let damage = m.injury ?? (projectiles.length ? Math.max(...projectiles.map((p) => p.damage ?? 0)) : null);
      let followUp = null;
      let effect = null;
      let weaponId = null;
      let chain = chainFrom(frames, target);
      if (category === 'special' && changeOf(chain)) { projectiles = []; damage = null; }
      if ((damage === null || damage === 0) && projectiles.length === 0) {
        if (category !== 'special') continue;
        // Our keys press the second Attack on the first tick its frame shows, so that frame lasts one tick, and a frame a key
        // opens loses its first (Davis's leap strikes 6 ticks after it starts, Deep's 4: 63 of 66 in the logs since 12-23).
        const next = chain.at(-1)?.transitions?.a, rise = chain.slice(0, -1).reduce((s, f) => s + f.wait + 1, 0) + 1;
        const after = next != null ? inspectMove(frames, next, (s) => isProjectile(spawnInfo(s))) : null;
        const afterShots = after ? after.spawns.map(spawnInfo).filter(isProjectile) : [];
        if (after && (after.injury > 0 || afterShots.length)) {
          m = { ...after, mp: m.mp || after.mp, hpCost: m.hpCost || after.hpCost,
                allowedWhenShort: m.allowedWhenShort, startupTicks: m.startupTicks - chain.at(-1).wait + after.startupTicks,
                hitTicks: rise + Math.max(0, after.hitTicks - 1) };
          projectiles = afterShots;
          damage = after.injury ?? Math.max(...afterShots.map((p) => p.damage ?? 0));
          followUp = ['attack'];
        } else {
          effect = effectOf(chain, chain.flatMap((f) => f.opoint ?? []).map((o) => objects.get(o.oid)));
          if (effect === 'weapon') {
            weaponId = chain.flatMap((f) => f.opoint ?? []).find((o) => objects.get(o.oid)?.type === 1)?.oid ?? null;
          }
        }
      }
      const carried = link ? carriedDamage(chain) : null;
      if (carried) damage = carried;
      const tail = followUp ? chainFrom(frames, chain.at(-1).transitions.a) : chain;
      if (followUp) {
        chain = [...chain.slice(0, -1), { ...chain.at(-1), wait: 0 }];
        if (!damagingItr(tail[0]).length) tail[0] = { ...tail[0], wait: tail[0].wait - 1 };
      }
      const held = heldLoop(tail);
      const charges = !!held && held.loop.some((f) => Math.abs(f.dvx) > 0);
      if (charges) projectiles = projectiles.map((p) => ({ ...p, range: null, falloff: null, area: null }));
      const best = projectiles.reduce((a, b) => (!a || (b.damage ?? 0) > (a.damage ?? 0) ? b : a), null);
      const shield = projectiles.length === 0 && !effect ? shieldOf(chain, objects) : null;
      const form = shield ? 'shield'
        : projectiles.length === 0 ? null
        : charges ? 'charge'
        : best?.whirlwind ? 'whirlwind'
        : held ? 'stream'
        : best?.area && !best.area.drifts ? 'burst'
        : null;
      const element = (form === 'charge' || projectiles.length === 0)
        ? elementOf(tail.flatMap((f) => damagingItr(f)))
        : best?.element ?? null;
      const strike = !effect && !carried && projectiles.length === 0
        ? strikeOf([...(followUp ? chain : []), ...tail, ...(held ? [...held.loop, ...held.loop] : [])])
        : null;
      // One miss distance per move, from the move data (the owner's 12-09
      // ruling): how close the enemy can stand before a plain shot spawns its
      // hitbox past his body and misses. Read from the profile; never recomputed.
      const deadzone = spawnDeadzone(frames, objects, target,
        { kind: effect ? 'utility' : projectiles.length > 0 ? 'ranged' : 'melee',
          form, spawns: projectiles.map((p) => p.oid) });
      if (effect === 'grab') {
        // The lunge carries the catch box forward: the furthest the box ever
        // gets, counting travel so far plus the box extent, raw. contactReach
        // adds the enemy's half-width once.
        let travel = 0, best = 0;
        for (const f of chain) {
          travel += Math.abs(f.dvx ?? 0) * ((f.wait ?? 0) + 1);
          for (const it of f.itr ?? []) {
            if (it.kind !== 3) continue;
            best = Math.max(best, travel + it.x + it.w - f.centerx);
          }
        }
        m = { ...m, reach: Math.round(Math.max(0, best)) };
      }
      if (effect === 'lift') {
        const at = chain.findIndex((f) => (f.itr ?? []).some((it) => it.kind === 10));
        const before = at < 0 ? [] : chain.slice(0, at);
        const boxes = at < 0 ? [] : (chain[at].itr ?? []).filter((it) => it.kind === 10);
        const cx = chain[at]?.centerx;
        const lifts = (at < 0 ? [] : chain.slice(at)).filter((f) => (f.itr ?? []).some((it) => it.kind === 10 || it.kind === 11));
        m = { ...m,
              startupTicks: before.reduce((s, f) => s + f.wait, 0),
              hitTicks: before.reduce((s, f) => s + f.wait + 1, 0),
              reach: Math.round(Math.max(0, ...boxes.map((it) => it.x + it.w - cx))),
              lift: { behind: Math.round(Math.max(0, ...boxes.map((it) => cx - (it.x ?? 0)))),
                      boxes: boxes.map((it) => ({ front: Math.round(it.x + it.w - cx), depth: it.zwidth || 16 })),
                      holdTicks: lifts.reduce((s, f) => s + f.wait + 1, 0),
                      busyTicks: chain.reduce((s, f) => s + f.wait + 1, 0) } };
      }

      (link ? linkMoves : moves).push({
        input,
        entry: target,
        category,
        name: basic?.label ?? frames.get(target)?.name ?? null,
        needsWeapon: basic?.needsWeapon ?? false,
        kind: effect ? 'utility' : projectiles.length > 0 ? 'ranged' : 'melee',
        effect,
        ...(weaponId != null ? { weaponId } : {}),
        followUp,
        ...(HP_BELOW[id]?.[target] ? { hpBelow: HP_BELOW[id][target] } : {}),
        ...(effect === 'transform' ? { becomes: becomesOf(chain) } : {}),
        ...(effect === 'invisible' ? { hiddenTicks: chain.at(-1).next - 1100 } : {}),
        ...(effect === 'clone' ? { clones: { count: Math.max(1, ...chain.flatMap((f) => (f.opoint ?? []).filter((o) => o.oid === id).map((o) => (o.facing >= 10 ? Math.floor(o.facing / 10) : 1)))), hp: 10 } } : {}),
        ...(effect?.startsWith('teleport') ? { goneTicks: goneTicksOf(chain), bodyTicks: bodyTicksOf(chain) } : {}),
        ...(effect ? { endsInto: Object.keys(chain.at(-1).transitions ?? {}) } : {}),
        ...(m.lift ? { lift: m.lift } : {}),
        mp: m.mp,
        hpCost: m.hpCost,
        mpTier: tierMp(m.mp),
        allowedWhenShort: m.allowedWhenShort || category !== 'special',
        startupTicks: m.startupTicks,
        hitTicks: m.hitTicks,
        reach: projectiles.length > 0 ? null : category === 'special' && strike ? strike.reach : m.reach,
        rangeBucket: projectiles.length > 0 ? 'far'
          : bucketRange((category === 'special' && strike ? strike.reach : m.reach) ?? 0),
        damage,
        damageTier: damage ? tierDamage(damage) : null,
        knocksDown: strike ? strike.knocksDown : hitFall(m, projectiles) > 60,
        fall: damage ? hitFall(m, projectiles) || 20 : null,
        breaksGuard: hitBdefend(m, projectiles) > 60,
        bdefend: damage ? hitBdefend(m, projectiles) : null,
        ...projectileRange(projectiles),
        ...(projectiles.some((p) => (p.count ?? 1) > 1) ? { fan: Math.max(...projectiles.map((p) => p.count ?? 1)) } : {}),
        ...(projectiles.length && Number.isFinite(projectiles[0].ahead) ? { spawnAhead: Math.max(0, projectiles[0].ahead) } : {}),
        ...(() => {
          if (!projectiles.length || !projectiles.every((p) => p.drift)) return {};
          const shots = chain.flatMap((f) => f.opoint ?? []).map((o) => spawnInfo({ oid: o.oid, action: o.action ?? 0 })).filter((p) => p.drift);
          return { drifts: { shots: shots.length, perTick: Math.abs(shots[0].drift), spread: new Set(shots.map((p) => Math.sign(p.drift))).size > 1 } };
        })(),
        homes: projectiles.some((p) => p.homes),
        clash: projectiles.some((p) => p.clash === 'all') ? 'all'
          : projectiles.some((p) => p.clash === 'shots') ? 'shots' : null,
        ...flightOf(projectiles),
        volley: projectiles.length > 0 ? volleyOf(frames, target, spawnInfo, isProjectile) : null,
        spawns: projectiles.map((p) => p.oid),
        // The point-blank miss distance, computed once here from the move data
        // (the owner's 12-09 ruling). The menu no longer prints it; the data
        // builders and the row filter read this field instead.
        ...(deadzone != null ? { spawnDeadzone: deadzone } : {}),
        ...(strike ? { hits: strike.hits, totalDamage: strike.damage, travel: strike.travel, leaps: strike.leaps, hitDamages: strike.hitDamages,
                       hitFalls: strike.hitFalls, hitAt: strike.hitAt, hitGuard: strike.hitGuard,
                       ...(strike.breaksBlockAt ? { breaksBlockAt: strike.breaksBlockAt } : {}),
                       ...(strike.blockedHits != null && !held ? { blockedHits: strike.blockedHits } : {}) } : {}),
        ...(projectiles.length === 0 ? { hitReach: m.reach } : {}),
        held: held ? { mpPerSecond: held.mpPerSecond } : null,
        form,
        ...(best?.area && form !== 'charge' ? { area: best.area } : {}),
        element,
        ...(best?.onFrozen && form !== 'charge' ? { onFrozen: best.onFrozen } : {}),
        ...(shield ? { shield } : {}),
      });
    }
  }

  moves.sort((a, b) => (b.damage ?? 0) - (a.damage ?? 0));
  const named = new Map();
  for (const mv of moves) named.set(mv.name, (named.get(mv.name) ?? 0) + 1);
  for (const mv of moves) if (mv.category === 'special' && named.get(mv.name) > 1) mv.name = `${mv.name ?? 'move'}_${mv.input}`;
  for (const mv of moves) if (mv.category === 'special') mv.name = renameMove(name, mv.name);
  for (const mv of linkMoves) mv.name = renameLink(name, mv.name, mv.entry, mv.input);
  for (const mv of moves) if (mv.kind === 'melee' && HIT_GAPS[name]?.[mv.name] != null) mv.hitGap = HIT_GAPS[name][mv.name];
  const ranged = moves.filter((m) => m.kind === 'ranged');
  const melee = moves.filter((m) => m.kind === 'melee');
  const bare = melee.filter((m) => !m.needsWeapon);

  const basicAttack = moves.find((m) => m.category === 'basic' && m.name === 'punch')
    ?? moves.find((m) => m.category === 'basic' && !m.needsWeapon);

  return {
    name,
    moves,
    linkMoves,
    archetype: basicAttack?.kind === 'ranged' ? 'ranged'
      : ranged.length > 0 ? 'mixed'
      : 'melee',
    basicAttack: basicAttack ?? null,
    hasRanged: ranged.length > 0,
    cheapestRangedMp: ranged.length ? Math.min(...ranged.map((m) => m.mp)) : null,
    meleeReach: bare.length ? Math.max(...bare.map((m) => m.hitReach)) : 0,
    bestMelee: bare[0] ?? null,
    bestRanged: ranged[0] ?? null,
  };
}

function fromAction(frames, action, maxDepth = 40) {
  let damage = 0;
  let fall = 0;
  let bdefend = 0;
  let moving = false;
  const falloff = [];
  let travelled = 0;
  let range = null;
  const seen = new Set();
  const order = [];
  const phases = [];
  let tick = 0, boxless = null;
  let id = action;
  for (let step = 0; step < maxDepth && frames.has(id) && !seen.has(id); step++) {
    seen.add(id);
    const f = frames.get(id);
    let injury = 0, pf = 0, pb = 0;
    for (const it of damagingItr(f)) {
      injury = Math.max(injury, it.injury);
      pf = Math.max(pf, it.fall ?? 0);
      pb = Math.max(pb, it.bdefend ?? 0);
      damage = Math.max(damage, it.injury);
      fall = Math.max(fall, it.fall);
      bdefend = Math.max(bdefend, it.bdefend);
    }
    if (injury > 0 && boxless == null) boxless = tick;
    const span = (f.wait ?? 0) + 1;
    const lastPhase = phases.at(-1);
    if (lastPhase && lastPhase.injury === injury && lastPhase.fall === pf && lastPhase.bdefend === pb) lastPhase.until = tick + span;
    else phases.push({ from: tick, until: tick + span, injury, fall: pf, bdefend: pb });
    tick += span;
    order.push({ id, injury, dvx: Math.abs(f.dvx) });
    if (Math.abs(f.dvx) > 0) moving = true;
    travelled += Math.abs(f.dvx) * f.wait;
    const last = falloff.at(-1);
    if (last && last.injury === injury && last.fall === pf && last.bdefend === pb) last.to = travelled;
    else falloff.push({ to: travelled, injury, fall: pf, bdefend: pb });
    if (f.next === 1000) { range = travelled; break; }
    if (f.next <= 0 || f.next >= 999) { id = null; break; }
    id = f.next;
  }
  const loopAt = range === null && seen.has(id) ? order.findIndex((o) => o.id === id) : -1;
  if (loopAt >= 0) {
    const inLoop = Math.max(...order.slice(loopAt).map((o) => o.injury));
    if (inLoop > 0) damage = inLoop;
  }
  const speed = Math.max(0, ...(loopAt >= 0 ? order.slice(loopAt) : order).map((o) => o.dvx)) || null;
  const finite = range !== null && range >= 100 && damage > 0;
  const drains = !finite && speed ? order.map((o) => lifeTicks(frames, o.id)).find((t) => t != null) : null;
  const front = Math.max(0, ...order.map((o) => reachOfFrame(frames.get(o.id))));
  const life = drains != null && damage > 0 ? { ticks: drains, travel: drains * speed, front: Math.round(front) } : null;
  const js = (loopAt >= 0 ? order.slice(loopAt) : order).map((o) => (frames.get(o.id)?.transitions?.j ?? 50) - 50);
  const drift = js.length && js.every((d) => d === js[0]) ? js[0] : 0;
  return { damage, fall, bdefend, speed, travels: moving && damage > 0, hitFront: Math.round(front),
           ...(drift ? { drift } : {}),
           range: finite ? Math.round(range) : null,
           falloff: finite ? falloff.filter((b) => b.injury > 0)
             .map((b) => ({ to: Math.round(b.to), injury: b.injury, fall: b.fall, bdefend: b.bdefend })) : null,
           ...(damage > 0 ? { phases: phases.filter((p, i) => p.injury > 0 || i === 0), boxlessTicks: boxless ?? 0 } : {}),
           ...(life ? { life } : {}) };
}

const STEERS = new Set([1, 2, 4, 7, 12, 14, 3, 6, 8, 9, 13]);

const steerCache = new Map();
export function steers(id, frames, frameId) {
  const key = `${id}/${frameId}`;
  if (!steerCache.has(key)) {
    const map = new Map(Object.entries(frames ?? {}).map(([k, v]) => [Number(k), v]));
    steerCache.set(key, chases(map, frameId));
  }
  return steerCache.get(key);
}

function clashOf(chain) {
  const boxed = chain.filter((f) => f.itr?.length || f.bdy?.length);
  const states = new Set(boxed.map((f) => f.state));
  return states.has(3005) ? 'all' : states.has(3006) ? 'shots' : null;
}

function chases(frames, action) {
  const seen = new Set();
  for (let id = action, step = 0; step < 20 && frames.has(id) && !seen.has(id); step++) {
    seen.add(id);
    const f = frames.get(id);
    if (STEERS.has(f.transitions?.Fa)) return true;
    if (f.next === 999) { id = 0; continue; }
    if (f.next <= 0 || f.next > 999) break;
    id = f.next;
  }
  return false;
}

function hiddenHit(frames, action, objectDamage) {
  const seen = new Set();
  for (let id = action, step = 0; step < 20 && frames.has(id) && !seen.has(id); step++) {
    seen.add(id);
    const f = frames.get(id);
    if (f.state === 3005 && f.transitions?.Fa) return objectDamage > 0 ? { damage: objectDamage } : null;
    const freeze = (f.itr ?? []).filter((it) => (it.kind === 15 || it.kind === 16) && it.injury > 0);
    if (freeze.length) {
      return { damage: Math.max(...freeze.map((it) => it.injury)), fall: Math.max(...freeze.map((it) => it.fall)),
               bdefend: Math.max(...freeze.map((it) => it.bdefend)), whirlwind: freeze.some((it) => it.kind === 15) };
    }
    if (f.next <= 0 || f.next >= 999) break;
    id = f.next;
  }
  return null;
}

const PLACED_KINDS = new Set([9, 15, 16]);
const PLACED_TICKS = 300;

function placedOf(frames, action, flipped, self, depth = 0) {
  const dir = flipped ? -1 : 1;
  let pos = 0, ticks = 0, life = 0, hp = OBJECT_HP, front = null, back = null, ended = false, hpOut = null;
  const sweep = (lo, hi) => { front = Math.max(front ?? -Infinity, hi); back = Math.max(back ?? -Infinity, -lo); };
  for (let id = action, step = 0; step < 200 && frames.has(id) && ticks < PLACED_TICKS; step++) {
    const f = frames.get(id);
    const cx = centreOf(f);
    const boxes = [...damagingItr(f), ...(f.itr ?? []).filter((it) => PLACED_KINDS.has(it.kind) && it.injury > 0)];
    const wait = f.wait + 1;
    const moved = pos + dir * (f.dvx ?? 0) * wait;
    for (const it of boxes) {
      const a = it.x - cx, b = it.x + it.w - cx;
      for (const p of [pos, moved]) sweep(dir > 0 ? p + a : p - b, dir > 0 ? p + b : p - a);
    }
    for (const o of f.opoint ?? []) {
      if (o.oid !== self || depth > 0) continue;
      const child = placedOf(frames, o.action, flipped !== (o.facing % 2 === 1), self, depth + 1);
      if (!child) continue;
      const at = pos + dir * (o.x - cx);
      sweep(at - child.back, at + child.front);
      life = Math.max(life, ticks + child.ticks);
    }
    pos = moved;
    ticks += wait;
    const drain = f.transitions?.a;
    if (drain > 0 && f.transitions?.d != null) {
      // The tick its hp runs out: the object stops acting there; its destroy frames only play out (John's field:
      // ceil(500/3) = 167, px.js @859438, where the frame chain alone gave 177).
      if (hp - drain * wait <= 0 && hpOut == null) hpOut = ticks - wait + Math.ceil(hp / drain);
      hp -= drain * wait;
      if (hp <= 0) { id = f.transitions.d; hp = Infinity; continue; }
    }
    if (f.next === 999) { id = 0; continue; }
    if (f.next <= 0 || f.next > 999) { ended = true; break; }
    id = f.next;
  }
  if (front == null) return null;
  return { front: Math.round(front), back: Math.round(back), travel: Math.round(Math.abs(pos)),
           ticks: ended ? Math.max(ticks, life) : Infinity, ...(hpOut != null && { hpOut }) };
}

function elementOf(itrs) {
  if (itrs.some((it) => it.effect === 3 || it.effect === 30 || it.kind === 16)) return 'ice';
  if (itrs.some((it) => [2, 20, 21, 22].includes(it.effect))) return 'fire';
  return null;
}

function shieldOf(chain, objects) {
  let tick = 0;
  for (const f of chain) {
    for (const o of f.opoint ?? []) {
      const hit = objects.get(o.oid)?.shieldAt?.(o.action);
      if (hit) return { ...hit, formsAt: tick, ahead: Math.round(o.x - centreOf(f)) };
    }
    tick += (f.wait ?? 0) + 1;
  }
  return null;
}

function becomesOf(chain) {
  if (chain.some((f) => f.state === 9995 || f.state === 9996)) return 'armour_off';
  if (chain.some((f) => f.state === 500)) return 'last_caught';
  const into = chain.find((f) => f.state >= 8000 && f.state < 9000)?.state;
  return into ? into - 8000 : null;
}

function laidHit(frames, action, self) {
  let travelled = 0;
  let best = null;
  const seen = new Set();
  for (let id = action, step = 0; step < 20 && frames.has(id) && !seen.has(id); step++) {
    seen.add(id);
    const f = frames.get(id);
    for (const o of f.opoint ?? []) {
      if (o.oid !== self || !frames.has(o.action) || o.action === action) continue;
      const hit = fromAction(frames, o.action);
      if (!(hit.damage > 0)) continue;
      const front = Math.max(0, ...chainFrom(frames, o.action).map((c) => reachOfFrame(c)));
      const reach = travelled + o.x - centreOf(f) + front;
      if (!best || reach > best.reach) best = { damage: hit.damage, fall: hit.fall, bdefend: hit.bdefend, reach };
    }
    travelled += Math.abs(f.dvx) * f.wait;
    if (f.next <= 0 || f.next >= 999) break;
    id = f.next;
  }
  return best;
}

function frozenHitOf(frames, action, self) {
  const chain = chainFrom(frames, action);
  const laid = chain.flatMap((f) => (f.opoint ?? []).filter((o) => o.oid === self && o.action !== action && frames.has(o.action)))
    .flatMap((o) => chainFrom(frames, o.action));
  const itrs = [...chain, ...laid].flatMap((f) => f.itr ?? []);
  if (itrs.some((it) => it.kind === 16 && it.injury > 0)) return 'refreezes';
  if (itrs.some((it) => (it.kind ?? 0) === 0 && it.effect === 30 && it.injury > 0)) return 'misses';
  if (itrs.some((it) => it.effect === 3 && it.injury > 0)) return 'plain';
  return null;
}

function bodyTicksOf(chain) {
  const at = chain.findIndex((f) => !(f.bdy?.length));
  return at < 0 ? null : chain.slice(0, at).reduce((s, f) => s + (typeof f.wait === 'number' ? f.wait : 0) + 1, 0);
}

const ZWIDTH = 16;

function goneTicksOf(chain) {
  const at = chain.findIndex((f) => f.state === 400 || f.state === 401);
  return chain.slice(0, at + 1).reduce((s, f) => s + (typeof f.wait === 'number' ? f.wait : 0) + 1, 0);
}

function effectOf(chain, spawned) {
  const change = changeOf(chain);
  if (change) return change;
  const states = new Set(chain.map((f) => f.state));
  const kinds = new Set(chain.flatMap((f) => (f.itr ?? []).map((it) => it.kind)));
  if (states.has(1700)) return 'heal_self';
  if (states.has(400)) return 'teleport_to_enemy';
  if (states.has(401)) return 'teleport_to_ally';
  if (states.has(500) || states.has(501)) return 'transform';
  if (kinds.has(10) || kinds.has(11)) return 'lift';
  if (kinds.has(3)) return 'grab';
  if (spawned.some((o) => o?.type === 0)) return 'clone';
  if (spawned.some((o) => o?.type === 1)) return 'weapon';
  if (spawned.some((o) => o?.heals)) return 'heal_ally';
  return 'unknown';
}

function heldLoop(chain) {
  const back = Math.abs(chain.at(-1)?.next ?? 0);
  const at = chain.findIndex((f) => f.id === back);
  if (at < 0) return null;
  const loop = chain.slice(at);
  const drain = loop.reduce((s, f) => s + (f.mp < 0 ? -f.mp : 0), 0);
  if (!drain) return null;
  const ticks = loop.reduce((s, f) => s + f.wait + 1, 0);
  return { loop, mpPerSecond: Math.round((drain / ticks) * 30) };
}

function changeOf(chain) {
  if (chain.some((f) => f.state === 9995 || f.state === 9996 || (f.state >= 8000 && f.state < 9000))) return 'transform';
  const end = chain.at(-1)?.next;
  if (end >= 1000 && end < 2000) return 'invisible';
  return null;
}

// Forward travel the caster has already made when the ball spawns: the spawn
// point rides along, so the overlap zone starts that far further out. Counts
// every frame from the cast entry through the spawn frame itself.
function carriedTravel(frames, entry, spawnFrame) {
  let carried = 0;
  const seen = new Set();
  for (let f = entry, hop = 0; hop < 20 && frames.get(f) && !seen.has(f); hop++) {
    seen.add(f);
    const fr = frames.get(f);
    carried += Math.abs(fr.dvx ?? 0) * ((fr.wait ?? 0) + 1);
    if (f === spawnFrame) break;
    const next = fr.next;
    if (typeof next !== 'number' || next <= 0 || next >= 999) break;
    f = next;
  }
  return carried;
}

// The single computation of a plain shot's point-blank miss distance: the spawn
// point plus the shot's own left edge, minus the enemy's half-width. Computed
// once per move in buildProfile and stored on the move; the menu, the builders
// and the row filter all read move.spawnDeadzone instead of recomputing it.
function spawnDeadzone(frames, objects, entry, move) {
  if (move?.kind !== 'ranged' || move?.form || !move?.spawns?.length) return null;
  if (entry == null || !frames?.get(entry)) return null;
  let f = entry;
  const seen = new Set();
  for (let hop = 0; hop < 20 && frames.get(f) && !seen.has(f); hop++) {
    seen.add(f);
    const fr = frames.get(f);
    for (const op of fr.opoint ?? []) {
      if (!move.spawns.includes(op.oid)) continue;
      const pf = objects.get(op.oid)?.frameAt?.(op.action ?? 0);
      const pit = pf?.itr?.find((i) => i.kind === 0 && (i.injury ?? 0) > 0);
      if (!pit) continue;
      const carried = carriedTravel(frames, entry, f);
      const pLeft = (op.x - (fr.centerx ?? 0)) + (pit.x - (pf.centerx ?? 0)) + carried;
      const dead = Math.round(pLeft - BODY_HALF);
      return dead >= 10 ? dead : null;
    }
    const next = fr.next;
    if (typeof next !== 'number' || next <= 0 || next >= 999) break;
    f = next;
  }
  return null;
}

function chainFrom(frames, entry, maxDepth = 40) {
  const out = [];
  const seen = new Set();
  for (let id = entry; out.length < maxDepth && frames.has(id) && !seen.has(id);) {
    seen.add(id);
    const f = frames.get(id);
    out.push(f);
    if (f.next <= 0 || f.next >= 999) break;
    id = f.next;
  }
  return out;
}

function volleyOf(frames, entry, spawnInfo, isProjectile, maxFrames = 80) {
  const shots = [];
  const linkAt = new Map();
  const marks = [];
  let tick = 0;
  let mp = 0;
  let links = 0;
  let loop = null;
  let id = entry;
  const seen = new Set();
  for (let n = 0; n < maxFrames && frames.has(id); n++) {
    const f = frames.get(id);
    if (typeof f.mp === 'number' && (id === entry || linkAt.has(id))) mp += Math.abs(f.mp) % 1000;
    else if (typeof f.mp === 'number' && f.mp < 0) mp += -f.mp % 1000;
    for (const o of f.opoint ?? []) {
      const s = spawnInfo({ oid: o.oid, action: o.action, count: o.facing >= 10 ? Math.floor(o.facing / 10) : 1 });
      if (!isProjectile(s)) continue;
      for (let c = 0; c < (s.count ?? 1); c++) shots.push({ tick, damage: s.damage, mp, ...(s.drift ? { drift: s.drift, range: s.range ?? null } : {}) });
    }
    const to = f.transitions?.a;
    if (to != null && frames.get(to)?.mp) {
      if (linkAt.has(to)) { loop = marks[linkAt.get(to)]; break; }
      linkAt.set(to, marks.length);
      marks.push({ tick: tick + f.wait + 1, mp, shots: shots.length });
      links++;
      tick += f.wait + 1;
      id = to;
      seen.clear();
      continue;
    }
    if (seen.has(id)) break;
    seen.add(id);
    tick += f.wait + 1;
    if (f.next <= 0 || f.next >= 999) break;
    id = f.next;
  }
  if (!links || shots.length < 2) return null;
  const out = { shots };
  if (loop) {
    out.loopShots = shots.length - loop.shots;
    out.loopMp = mp - loop.mp;
    out.loopTicks = shots.at(-1).tick - shots[shots.length - 1 - out.loopShots].tick;
  }
  return out;
}

export function damageAt(move, distance) {
  if (!move.falloff) return move.damage;
  return move.falloff.find((b) => distance <= b.to)?.injury ?? 0;
}


function projectileRange(projectiles) {
  const best = projectiles.length ? projectiles.reduce((a, b) => ((b.damage ?? 0) > (a.damage ?? 0) ? b : a)) : null;
  const timing = best?.phases ? { phases: best.phases.filter((p) => p.injury > 0), boxlessTicks: best.boxlessTicks ?? 0 }
    : best?.boxlessTicks != null ? { boxlessTicks: best.boxlessTicks } : {};
  if (!projectiles.length || projectiles.some((p) => !p.falloff)) return { range: null, falloff: null, ...timing };
  return { range: best.range, falloff: best.falloff, ...timing };
}

function flightOf(projectiles) {
  if (!projectiles.length) return {};
  const best = projectiles.reduce((a, b) => ((b.damage ?? 0) > (a.damage ?? 0) ? b : a));
  return best.homes ? { flightTicks: best.flightTicks ?? null } : { speed: best.speed ?? null };
}

const hitFall = (m, projectiles) => (m.injury != null ? m.fall
  : Math.max(0, ...projectiles.map((p) => p.fall ?? 0)));
const hitBdefend = (m, projectiles) => (m.injury != null ? m.bdefend
  : Math.max(0, ...projectiles.map((p) => p.bdefend ?? 0)));

export function buildObjectIndex(parsedById) {
  const objects = new Map();
  for (const [id, { header, frames }] of parsedById) {
    let damage = 0;
    let moving = false;
    const hits = [];
    for (const f of frames.values()) {
      for (const it of damagingItr(f)) damage = Math.max(damage, it.injury);
      hits.push(...(f.itr ?? []).filter((it) => it.injury > 0));
      if (Math.abs(f.dvx) > 0) moving = true;
    }
    objects.set(id, {
      name: header.name ?? null,
      type: header.type ?? null,
      damage,
      travels: moving && damage > 0,
      heals: [...frames.values()].some((f) => (f.itr ?? []).some((it) => it.kind === 8)),
      at: (action) => (frames.has(action) ? fromAction(frames, action) : null),
      frameAt: (action) => frames.get(action) ?? null,
      hiddenAt: (action) => hiddenHit(frames, action, damage),
      laidAt: (action) => laidHit(frames, action, id),
      chasesAt: (action) => chases(frames, action),
      clashAt: (action) => clashOf(chainFrom(frames, action)),
      frozenAt: (action) => frozenHitOf(frames, action, id),
      placedAt: (action, flipped) => placedOf(frames, action, flipped, id),
      leadAt: (action) => {
        const lead = (from, depth) => {
          let t = 0, best = null;
          for (const f of chainFrom(frames, from)) {
            if ((f.itr ?? []).some((it) => [0, 15, 16].includes(it.kind ?? 0) && it.injury > 0)) return best == null ? t : Math.min(best, t);
            for (const o of f.opoint ?? []) {
              if (o.oid !== id || depth > 3) continue;
              const child = lead(o.action, depth + 1);
              if (child != null && (best == null || t + child < best)) best = t + child;
            }
            if (best != null && best <= t) return best;
            t += (f.wait ?? 0) + 1;
          }
          return best;
        };
        return lead(action, 0);
      },
      shieldAt: (action) => {
        const box = chainFrom(frames, action).flatMap((f) => f.itr ?? []).find((it) => it.kind === 9 && it.injury > 0);
        if (!box) return null;
        const placed = placedOf(frames, action, false, id);
        return { damage: box.injury, fall: box.fall, bdefend: box.bdefend ?? 0, knocksDown: box.fall > 60,
                 ticks: placed?.hpOut ?? placed?.ticks ?? 0 };
      },
      element: elementOf(hits),
    });
  }
  return objects;
}
