// Grade a selected path against the same incoming attack and field boxes used by the probe builders.
import { blocksAt, contacts, contactTarget, fighterHit, fighterResult, objectThing } from './engine-targets.mjs';
import { probePaths } from './probe-paths.mjs';
import { meet } from '../src/lf2data/interactions.mjs';
import { damagingItr } from '../src/lf2data/frames.mjs';
import { framesFor } from '../src/lf2data/tables.mjs';
import { resolvesFirstSameTick } from './paid-cancel.mjs';

const STOPPED = new Set(['stops', 'sent_back', 'turned_sent_back', 'sent_back_homes']);
const verdict = (value, reason, rules = [], group = null, tick = null) => ({ value, reason, rules, group, tick });
const unknown = (reason) => verdict('ungraded', reason);
const pass = (reason, rules, group, tick) => verdict('pass', reason, rules, group, tick);
const fail = (reason, rules, group, tick) => verdict('fail', reason, rules, group, tick);
const byTick = new WeakMap();
function samplesByTick(samples) {
  if (!byTick.has(samples)) {
    const ticks = new Map();
    for (const sample of samples) {
      if (!ticks.has(sample.tick)) ticks.set(sample.tick, []);
      ticks.get(sample.tick).push(sample);
    }
    byTick.set(samples, ticks);
  }
  return byTick.get(samples);
}

export function fromMeeting(ours, theirs, result, tick, ok, reason, extraRules = []) {
  const group = contactTarget({ ours, theirs, meetResult: result, tick }).group;
  return { ...verdict(ok ? 'pass' : 'fail', reason, [...new Set([...result.rules, ...extraRules])], group, tick),
    meeting: { ours: result.ours, theirs: result.theirs } };
}

export function raceStrike(parts, track, body) {
  const arrival = track.arrival.tick;
  for (const foe of track.samples) {
    if (foe.tick > arrival) break;
    const foeHit = damagingItr(foe.frame)[0];
    for (const part of parts) {
      for (const own of part.samples.filter((s) => s.tick === foe.tick)) {
        const attack = part.thing(own);
        if (!attack) continue;
        const hitEnemy = fighterHit(own, foe);
        const hitAttack = attack.kind !== 'strike' && contacts(foe, own).length > 0;
        if (!hitEnemy && !hitAttack) continue;
        const hit = foeHit ?? (track.arrival.frame && fighterHit(track.arrival, body));
        if (!hit) {
          if (hitEnemy && track.type === 'swing') return unknown('earlier_hit_vs_grounded_swing');
          continue;
        }
        const attacker = track.thing(foe, hit);
        const result = meet(attack, attacker);
        if (result.ours === 'unsettled') return verdict('unsettled', 'unsettled_engine_meeting');
        if (track.type === 'fire_run') {
          if (result.rules.includes('R4') && hitAttack) return fromMeeting(attack, attacker, result, foe.tick, false, 'run_destroys_counter', ['R1']);
          if (hitEnemy && foe.tick < arrival) return fromMeeting(attack, attacker, result, foe.tick, true,
            'hit_ends_fire_run', ['R2']);
          if (foe.tick === arrival && (hitEnemy || hitAttack)) return fromMeeting(attack, attacker, result, foe.tick, false,
            'run_hits_us', ['R1']);
        } else if (foe.tick === arrival) {
          return fromMeeting(attack, attacker, result, foe.tick, false, 'grounded_swing_hits_us');
        } else if (hitEnemy) {
          return unknown('earlier_hit_vs_grounded_swing');
        }
      }
    }
  }
  return null;
}

export function objectMeeting(parts, track, arrival = track.arrival.tick) {
  const candidates = [];
  const ticks = samplesByTick(track.samples);
  for (const part of parts) {
    for (const own of part.samples) {
      if (own.tick > arrival) break;
      const attack = part.thing(own);
      if (!attack) continue;
      for (const foe of ticks.get(own.tick) ?? []) {
        if (!contacts(own, foe).length
          && (attack.kind === 'strike' || !contacts(foe, own).length)) continue;
        const target = objectThing(foe);
        if (!target) continue;
        const result = meet(attack, target);
        if (result.theirs === 'unsettled') candidates.push(verdict('unsettled', 'unsettled_engine_meeting', [], null, own.tick));
        else if (own.tick === arrival && STOPPED.has(result.theirs) && !resolvesFirstSameTick(attack.kind, target.kind)) {
          candidates.push(verdict('ungraded', 'same_tick_object_order', [], null, own.tick));
        } else candidates.push(fromMeeting(attack, target, result, own.tick, STOPPED.has(result.theirs),
          STOPPED.has(result.theirs) ? 'incoming_stopped_or_returned' : 'incoming_continues'));
      }
    }
  }
  candidates.sort((a, b) => a.tick - b.tick);
  const first = candidates[0];
  if (first && candidates.some((v) => v.tick === first.tick && v.value === 'unsettled')) return verdict('unsettled', 'unsettled_engine_meeting');
  if (first && candidates.some((v) => v.tick === first.tick && v.value === 'ungraded')) return unknown('same_tick_object_order');
  if (first && candidates.some((v) => v.tick === first.tick && v.group !== first.group)) return unknown('ambiguous_engine_contact');
  return first;
}

export function pathVerdict(option, ask, track, isStatic = false) {
  const { arena, profile } = ask;
  const lastTick = track.samples.at(-1).tick;
  const fighter = ['fire_run', 'swing'].includes(track.type);
  // A logged fallback swing has just one projected strike pose. A hit in
  // that pose is usable. Evading it cannot prove the rest of the swing missed.
  const incomplete = track.type === 'swing' && track.samples.length === 1
    || track.type === 'fire_run' && lastTick === 45
    || track.entity.id === 215;
  const ticks = samplesByTick(track.samples);
  const frames = framesFor(arena.me.id);
  // The save records the current frame but not the gait counter. Once a
  // walk starts, check all four body poses at the same position.
  const walkBodies = [5, 6, 7, 8].map((id) => frames?.[arena.held?.type === 2 ? id + 7 : id]).filter(Boolean);
  const walking = (body) => body.tick > 0 && body.frame.state === 1 && walkBodies.length > 0;
  const contact = (body) => ticks.get(body.tick)?.find((s) => walking(body)
    ? walkBodies.every((frame) => contacts(s, { ...body, frame }).length) : contacts(s, body).length);
  const paths = probePaths(option, arena, profile, lastTick, fighter
    ? new Map(track.samples.map((s) => [s.tick, s])) : null, contact);
  const grades = paths.map(({ samples, parts, reason }) => {
    const arrival = samples.length ? contact(samples.at(-1)) : null;
    const possible = samples.find((b) => walking(b) && b.tick < (arrival?.tick ?? Infinity)
      && ticks.get(b.tick)?.some((s) => walkBodies.some((frame) => contacts(s, { ...b, frame }).length)));
    if (!isStatic && fighter) {
      const counter = raceStrike(parts, { ...track, arrival: arrival ?? { tick: Infinity } }, samples[0]);
      if (counter) return possible && counter.tick >= possible.tick ? unknown('walk_pose_contact_order') : counter;
    }
    if (!isStatic && !fighter) {
      const meeting = objectMeeting(parts, track, arrival?.tick ?? Infinity);
      if (meeting?.value === 'pass' || (meeting && meeting.value !== 'fail')) {
        return possible && meeting.tick >= possible.tick ? unknown('walk_pose_contact_order') : meeting;
      }
      // Losing an attack alone does not prove the moving fighter was hit.
    }
    if (isStatic) {
      for (const part of parts) for (const ours of part.samples) {
        const theirs = ticks.get(ours.tick)?.find((s) => contacts(ours, s).length
          || (part.thing(ours)?.kind !== 'strike' && contacts(s, ours).length));
        if (!theirs || (arrival && ours.tick >= arrival.tick)) continue;
        const attack = part.thing(ours), hazard = objectThing(theirs);
        if (!attack || !hazard) continue;
        const result = meet(attack, hazard);
        if (STOPPED.has(result.ours)) return fromMeeting(attack, hazard, result, ours.tick, false, 'static_stops_attack');
      }
    }
    if (arrival) {
      const body = samples[arrival.tick];
      const hit = fighterHit(arrival, walking(body) ? { ...body, frame: walkBodies[0] } : body);
      const blocking = blocksAt(arena.me, arrival.tick) === true && body.frame.state === 7;
      const result = fighterResult(hit, arrival, body,
        { ...arena.me, frame: body.frame.id, doing: undefined, guard: Math.max(0, arena.me.guard - arrival.tick) }, blocking);
      if (!result) return unknown('moving_body_contact_unsettled');
      if (result.value === 'missed') return unknown('moving_body_contact_unsettled');
      if (['block_holds', 'block_breaks'].includes(result.value)) {
        return track.type === 'fire_run' ? unknown('multi_hit_fire_run_after_block')
          : pass('existing_guard_blocks_contact', result.rules, null, arrival.tick);
      }
      const rules = [...new Set([...result.rules, ...(track.type === 'fire_run' ? ['R1'] : [])])];
      return fail('fighter_path_hit', rules, null, arrival.tick);
    }
    if (possible) return unknown('walk_pose_contact_order');
    if (reason) return unknown(reason);
    if (incomplete) return unknown('incoming_path_incomplete');
    return pass('fighter_path_clear', [], null, lastTick);
  });
  const first = grades[0];
  if (grades.every((v) => v.value === first.value && v.group === first.group)) return first;
  return unknown('fighter_input_branches_disagree');
}
