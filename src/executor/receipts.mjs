export function createReceipts() {
  let seq = 0, exec = null, prevKeys = [];
  const owners = new Map();
  return {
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
