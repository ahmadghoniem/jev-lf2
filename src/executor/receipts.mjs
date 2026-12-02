/**
 * B8 (housekeeping-1202.md): execution receipts for the tick log. Each execution (an accepted answer carried out, or
 * the reflex taking the keys) gets an id; every tick row says which execution held the keys, who it belongs to (the
 * model or the reflex, by kind), the slot it is aimed at, and the keys first pressed on that tick; each of our spawned
 * objects keeps the id of the execution that cast it, so a hit that lands later is still credited to it. Before, the
 * log had the action name, the controller and the keys held, and an object only its slot and side: two answers of the
 * same name ran together, and a delayed shot's hit could not be told from the move running when it landed.
 */
export function createReceipts() {
  let seq = 0, exec = null, prevKeys = [];
  const owners = new Map();   // our spawned object's slot -> the execution id that cast it
  return {
    /**
     * One tick. `fresh`: an answer was accepted on this tick that starts its move again (not one finishing a special
     * it already started). Returns the row fields: { exec: { id, action, by, target }, pressed, owners }.
     */
    step({ action, by, fresh = false, target = null, keys = [], ownSlots = [] }) {
      if (!exec || fresh || exec.action !== action || exec.by !== by) exec = { id: ++seq, action, by, target };
      const pressed = keys.filter((k) => !prevKeys.includes(k));
      prevKeys = [...keys];
      const live = new Set(ownSlots);
      for (const s of [...owners.keys()]) if (!live.has(s)) owners.delete(s);
      for (const s of ownSlots) if (!owners.has(s)) owners.set(s, exec.id);
      return { exec: { ...exec }, pressed, owners: Object.fromEntries(owners) };
    },
  };
}
