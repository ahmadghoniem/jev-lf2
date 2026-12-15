export function createReceipts() {
  let seq = 0, exec = null, prevKeys = [];
  const owners = new Map();
  let prevOwners = new Map();
  let lastProj = new Map();
  return {
    castOf(slot) {
      return owners.get(slot) ?? prevOwners.get(slot) ?? null;
    },
    step({ action, by, fresh = false, target = null, keys = [], ownSlots = [], liveSlots, projectiles } = {}) {
      if (!exec || fresh || exec.action !== action || exec.by !== by) exec = { id: ++seq, action, by, target };
      const pressed = keys.filter((k) => !prevKeys.includes(k));
      prevKeys = [...keys];
      prevOwners = new Map(owners);
      const live = new Set(liveSlots ?? ownSlots);
      if (Array.isArray(projectiles)) {
        const curBySlot = new Map(projectiles.map((p) => [p.slot, p]));
        const spawned = projectiles.filter((p) => !lastProj.has(p.slot));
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
