import { framesFor, profileById } from '../lf2data/tables.mjs';
import { resolveMoveName, logObjectId } from './hitlog.mjs';

const inputMatches = (action, move) => {
  const name = action?.replace(/^(special_|then_)/, '');
  return name === move || name?.startsWith(`${move}_`) || (name === 'shoot' && ['punch', 'arrow'].includes(move));
};

export function createCastTracker() {
  const inputs = [], starts = [], objects = new Map(), clones = new Map();
  let active = null, priorFrame = null, priorId = null;
  const engineId = logObjectId;
  const findStart = (id, frame, engineTick) => {
    const move = resolveMoveName({ id, frame });
    return starts.findLast((s) => s.id === id && s.move === move && (engineTick == null || s.engineTick == null || s.engineTick <= engineTick)) ?? null;
  };
  const bind = (o, me) => {
    if (o?.objectId == null) return null;
    const key = engineId(o.objectId);
    if (objects.has(key)) return objects.get(key);
    const parentId = engineId(o.parentObjectId);
    const parent = objects.get(parentId);
    const start = o.originalOwner === me.slot && o.casterSlot === me.slot && o.originObserved && o.casterId != null
      ? findStart(o.casterId, o.casterFrame, o.spawnTick) : null;
    const cast = parentId != null ? parent : start?.exec != null ? { exec: start.exec, tick: start.tick }
      : o.originalOwner === me.slot ? clones.get(o.casterSlot) : null;
    objects.set(key, cast ?? null);
    return cast ?? null;
  };
  return {
    input(input, engineTick) {
      inputs.push({ ...input, engineTick });
      while (inputs.length > 64) inputs.shift();
    },
    observe(me, observation, tick, live = [], rawHits = []) {
      const change = (id, frame, engineTick, fromInput = false) => {
        const move = resolveMoveName({ id, frame });
        const entry = profileById(id)?.moves?.some((m) => m.name === move && m.entry === frame);
        if (active?.id === id && active.move === move && !(fromInput && entry && priorFrame !== frame)) {
          priorFrame = frame; priorId = id; return;
        }
        const before = (p) => engineTick == null || p.engineTick == null || p.engineTick <= engineTick;
        const input = inputs.findLast((p) => p.trigger !== false && tick - p.tick <= 10 && before(p) && inputMatches(p.action, move));
        const recent = fromInput ? inputs.findLast((p) => p.trigger !== false && tick - p.tick <= 2 && before(p)) : null;
        const attack = [3, 15, 18, 19, 1700].includes(framesFor(id)?.[frame]?.state);
        const matchingTransition = fromInput ? inputs.findLast((p) => tick - p.tick <= 2 && before(p) && inputMatches(p.action, move)) : null;
        const trigger = (attack ? recent : null) ?? input ?? matchingTransition;
        active = { id, move, frame, engineTick, tick, exec: trigger?.exec ?? null };
        starts.push(active);
        priorFrame = frame; priorId = id;
      };
      for (const e of observation.inputTransitions ?? []) if (e.slot === me.slot) change(e.id, e.to, e.tick, true);
      if (me.frame !== priorFrame || me.id !== priorId) change(me.id, me.frame, observation.engineTick);
      const cloneSlots = new Set(live.filter((e) => e.type === 0 && e.logActive !== false && e.slot !== me.slot && e.parent === me.slot).map((e) => e.slot));
      for (const slot of cloneSlots) if (!clones.has(slot)) {
        const start = starts.findLast((s) => profileById(s.id)?.moves?.some((m) => m.name === s.move && m.effect === 'clone'));
        if (start?.exec != null) clones.set(slot, { exec: start.exec, tick: start.tick });
      }
      const spawned = observation.spawns ?? [];
      for (const o of spawned) bind(o, me);
      for (const h of rawHits) if (h.objectTelemetry) bind(h.objectTelemetry, me);
      for (const e of live) if (e.objectTelemetry) bind(e.objectTelemetry, me);
      for (const slot of clones.keys()) if (!cloneSlots.has(slot) && !rawHits.some((h) => h.hitter === slot || h.objectTelemetry?.casterSlot === slot)) clones.delete(slot);
      return active?.exec != null ? { exec: active.exec, tick: active.tick, move: active.move } : null;
    },
    objectCast(o) { return objects.get(typeof o?.objectId === 'string' ? o.objectId : engineId(o?.objectId)) ?? null; },
    hitCast(h, me) {
      if (h.objectTelemetry) {
        const o = h.objectTelemetry;
        if (o.deflectedBy != null) {
          if (o.deflectorOwner !== me?.slot) return null;
          if (o.deflectorObjectId != null) return objects.get(engineId(o.deflectorObjectId)) ?? null;
          if (o.deflectedBy !== me?.slot) return clones.get(o.deflectedBy) ?? null;
          const start = findStart(o.deflectorId, o.deflectorFrame, o.deflectionTick ?? h.tick);
          return start?.exec != null ? { exec: start.exec, tick: start.tick } : null;
        }
        return objects.get(engineId(o.objectId)) ?? null;
      }
      if (h.cloneParent === me?.slot || (h.hitter !== me?.slot && h.owner === me?.slot)) {
        const clone = clones.get(h.hitter);
        if (clone) return clone;
      }
      if (h.hitter !== me?.slot || h.id == null) return null;
      const start = findStart(h.id, h.frame, h.tick);
      return start?.exec != null ? { exec: start.exec, tick: start.tick } : null;
    },
  };
}

export function createControlLog(bindings, modelSource) {
  let previousKeys = [], previousMe = null, span = null;
  return {
    get previousKeys() { return previousKeys; },
    get previousMe() { return previousMe; },
    observe({ tick, held, reflex, me, hits = [], source, dispatched = [] }) {
      const released = [...new Set([...previousKeys.filter((k) => !held.includes(k)),
        ...dispatched.filter((k) => previousKeys.includes(k) || !held.includes(k))])];
      const opposingKeys = (held.includes(bindings.left) && held.includes(bindings.right))
        || (held.includes(bindings.up) && held.includes(bindings.down));
      const direction = held.includes(bindings.left) ? 'left' : held.includes(bindings.right) ? 'right' : null;
      const block = held.includes(bindings.defend);
      const turnOnly = reflex?.action === 'defend' && !block && direction != null;
      const crossUp = !!(span && reflex?.kind === span.kind && direction && span.direction && direction !== span.direction);
      let end = null;
      if (span) {
        const guardBroken = me?.doing === 'broken_guard' || hits.some((h) => h.victim === me?.slot && h.guardBroken);
        const hit = hits.some((h) => h.victim === me?.slot && !h.blocked && h.hp > 0);
        if (guardBroken || hit || !reflex || reflex.kind !== span.kind) {
          const reason = guardBroken ? 'guardBroken' : span.turnOnly ? 'turnOnlyNoBlock' : span.crossUp ? 'crossUpTurn'
            : hit ? 'hitOutOfBlock' : source === modelSource ? 'answerArrived' : 'expired';
          end = { kind: span.kind, startTick: span.startTick, lastTick: span.lastTick, reason };
          span = null;
        }
      }
      if (reflex) span = { kind: reflex.kind, startTick: span?.startTick ?? tick, lastTick: tick,
        direction: direction ?? span?.direction, turnOnly, crossUp };
      previousKeys = [...held];
      previousMe = me;
      return { released, opposingKeys, ...(turnOnly && { reflexTurnOnly: true }), ...(crossUp && { reflexCrossUp: true }),
        ...(end && { reflexEndReason: end.reason, reflexEnd: end }) };
    },
    finish() {
      if (!span) return null;
      const end = { kind: span.kind, startTick: span.startTick, lastTick: span.lastTick,
        reason: span.turnOnly ? 'turnOnlyNoBlock' : span.crossUp ? 'crossUpTurn' : 'expired' };
      span = null;
      return end;
    },
  };
}

export function createReceipts() {
  let seq = 0, exec = null, prevKeys = [];
  const owners = new Map();
  let prevOwners = new Map();
  let lastProj = new Map();
  return {
    castOf(slot) {
      return owners.get(slot) ?? prevOwners.get(slot) ?? null;
    },
    step({ action, by, fresh = false, target = null, keys = [], ownSlots = [], liveSlots, projectiles, attributedObjects } = {}) {
      if (!exec || fresh || exec.action !== action || exec.by !== by) exec = { id: ++seq, action, by, target };
      const pressed = keys.filter((k) => !prevKeys.includes(k));
      prevKeys = [...keys];
      prevOwners = new Map(owners);
      if (attributedObjects) {
        owners.clear();
        for (const o of attributedObjects) if (o.spawnExecution != null) owners.set(o.slot, o.spawnExecution);
        return { exec: { ...exec }, pressed, owners: Object.fromEntries(owners), prevOwners: Object.fromEntries(prevOwners) };
      }
      const live = new Set(liveSlots ?? ownSlots);
      if (Array.isArray(projectiles)) {
        const curBySlot = new Map(projectiles.map((p) => [p.slot, p]));
        const spawned = projectiles.filter((p) => !lastProj.has(p.slot) || lastProj.get(p.slot).id !== p.id);
        for (const p of spawned) if (lastProj.has(p.slot)) owners.delete(p.slot);
        for (const [slot, prev] of lastProj) {
          if (curBySlot.has(slot) || !owners.has(slot)) continue;
          if (prev.frame !== 30 && prev.frame !== 31) continue;
          const match = spawned.find((p) => (p.id === prev.id || p.id === 209)
            && Math.hypot((p.x ?? 0) - (prev.x ?? 0), (p.z ?? 0) - (prev.z ?? 0)) <= 80);
          if (match && !owners.has(match.slot)) {
            const orig = owners.get(slot);
            owners.set(match.slot, orig);
            prevOwners.set(match.slot, orig);
          }
        }
        lastProj = curBySlot;
      }
      for (const s of [...owners.keys()]) if (!live.has(s)) owners.delete(s);
      for (const s of ownSlots) if (!owners.has(s)) owners.set(s, exec.id);
      return { exec: { ...exec }, pressed, owners: Object.fromEntries(owners), prevOwners: Object.fromEntries(prevOwners) };
    },
  };
}

// Attempts are separate from execution ownership: an accepted answer can wait, be interrupted, or never start.
export function createAttackReceipts() {
  let sequence = 0, active = null, events = [];
  // Follow-ups get their own tally per game (the owner, 12-15: "Log a per-game count of follow-ups landed, late and
  // MP-short"; target: landed in at least 95% of picks). `late` is counted by the loop when a pick arrives after its
  // window closed; every other way a picked follow-up ends is in `ended` by reason (`short_mp`, `new_answer`, ...).
  const counts = { attempts: 0, triggers: 0, starts: 0, terminal: {}, followUps: { picked: 0, landed: 0, late: 0, ended: {} } };
  const emit = (event) => events.push(event);
  const close = (reason, tick) => {
    if (!active) return;
    counts.terminal[reason] = (counts.terminal[reason] ?? 0) + 1;
    if (String(active.action).startsWith('then_')) {
      if (reason === 'started') counts.followUps.landed++;
      else counts.followUps.ended[reason] = (counts.followUps.ended[reason] ?? 0) + 1;
    }
    emit({ id: active.id, event: 'end', tick, reason });
    active = null;
  };
  return {
    counts,
    begin({ action, judgementTick, tick, entry, frames }) {
      close('replaced', tick);
      active = { id: ++sequence, action, judgementTick, entry, frames, triggered: false };
      counts.attempts++;
      if (String(action).startsWith('then_')) counts.followUps.picked++;
      emit({ id: active.id, event: 'attempt', tick, action, judgementTick });
    },
    observe({ tick, frame, previousFrame }) {
      const chain = new Set();
      let at = active?.entry;
      while (at > 0 && at < 999 && active?.frames?.[at] && !chain.has(at) && chain.size < 32) {
        chain.add(at);
        at = Math.abs(active.frames[at].next ?? 0);
      }
      if (active?.entry != null && !chain.size) chain.add(active.entry);
      if (active?.triggered && chain.has(frame) && !chain.has(previousFrame)) {
        counts.starts++;
        emit({ id: active.id, event: 'started', tick, frame });
        close('started', tick);
      }
    },
    trigger({ tick, key, entry }) {
      if (!active || active.triggered) return;
      if (entry != null) active.entry = entry;
      active.triggered = true;
      counts.triggers++;
      emit({ id: active.id, event: 'trigger', tick, key });
    },
    close,
    drain() { const result = events; events = []; return result; },
  };
}

export function observeBurstKeys(keyboard, triggerKey, onTrigger) {
  const monitored = Object.create(keyboard);
  for (const method of ['tap', 'hold', 'quickDouble', 'doubleTap']) {
    monitored[method] = async (...args) => {
      const before = keyboard.dispatchCount(triggerKey);
      const result = await keyboard[method](...args);
      if (keyboard.dispatchCount(triggerKey) > before) onTrigger(triggerKey);
      return result;
    };
  }
  return monitored;
}
