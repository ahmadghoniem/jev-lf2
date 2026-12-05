
import { setTimeout as sleep } from 'node:timers/promises';

export const P4_KEYS = {
  up: 'KeyI', down: 'Comma', left: 'KeyJ', right: 'KeyL',
  attack: 'KeyK', jump: 'Space', defend: 'Period',
};

export const BINDING_SLOTS = ['up', 'down', 'left', 'right', 'attack', 'jump', 'defend', 'x1', 'x2', 'x3'];
const SEP = String.fromCharCode(0xa9);

export async function bindingStore(cdp) {
  const storageKey = JSON.parse(await cdp.evaluate(
    `JSON.stringify(Object.keys(localStorage).find(k => (localStorage.getItem(k)||'').startsWith('P1${SEP}')) ?? null)`));
  if (!storageKey) throw new Error('no key-binding entry in localStorage');
  const at = JSON.stringify(storageKey);
  return {
    storageKey,
    read: async () => JSON.parse(await cdp.evaluate(`JSON.stringify(localStorage.getItem(${at}))`)),
    write: (value) => cdp.evaluate(`localStorage.setItem(${at}, ${JSON.stringify(value)})`),
  };
}

export function decodeBindings(raw) {
  const parts = raw.split(SEP);
  const out = {};
  for (let i = 0; i < parts.length; i += BINDING_SLOTS.length + 1) {
    const player = parts[i];
    if (player) out[player] = Object.fromEntries(BINDING_SLOTS.map((s, j) => [s, parts[i + 1 + j]]));
  }
  return out;
}
export const encodeBindings = (cfg) => Object.entries(cfg)
  .flatMap(([p, keys]) => [p, ...BINDING_SLOTS.map((s) => keys[s] ?? 'None')]).join(SEP);

export async function readBindings(cdp, player = 'P4') {
  const keys = decodeBindings(await (await bindingStore(cdp)).read())[player];
  if (!keys) throw new Error(`no bindings for ${player}`);
  return Object.fromEntries(BINDING_SLOTS.slice(0, 7).map((s) => [s, keys[s]]));
}

const TAP_MS = 100;
const FRAME_MS = 50;
const RECENT_MS = 600;
const COMBO_SHOWN_MS = 1000;
const DOUBLE_TAP_MS = 200;

function comboReader() {
  let stage = 1;
  let via = null;
  let last = null;
  let fired = null;
  const completes = (slot) => stage === 2
    && (slot === 'attack' || (slot === 'jump' && via !== 'jump'));
  return {
    completes,
    via: () => via,
    stage: () => stage,
    fired: () => fired,
    press(slot, at = Date.now()) {
      const sameFrame = last && at - last.at < FRAME_MS;
      const before = last;
      last = { slot, at };
      if (slot === 'defend') {
        if (sameFrame && before.slot !== 'attack' && before.slot !== 'defend') { stage = 2; via = before.slot; }
        else { stage = 1; via = null; }
        return;
      }
      if (stage === 1 && slot !== 'attack') { stage = 2; via = slot; return; }
      if (stage === 2 && sameFrame && slot !== 'attack' && slot !== 'jump') return;
      if (completes(slot)) fired = { via, last: slot, at };
      stage = 0; via = null;
    },
  };
}

const SLOT_OF_CODE = { 9: 'defend', 0: 'jump', 5: 'attack', 8: 'up', 2: 'down', 4: 'left', 6: 'right' };

function replayReader(slots) {
  let stage = 0;
  let via = null;
  for (const s of slots) {
    if (s === 'defend') { stage = 1; via = null; }
    else if (stage === 1 && s !== 'attack') { stage = 2; via = s; }
    else { stage = 0; via = null; }
  }
  return { stage, via };
}

export function keyboard(cdp, bindings = P4_KEYS) {
  const allowed = new Set(Object.values(bindings));
  const slotOf = new Map(Object.entries(bindings).map(([slot, code]) => [code, slot]));
  const down = new Set();
  const releasing = new Map();
  const combo = comboReader();
  const releasedAt = new Map();
  let dispatched = 0;
  const keyDownCounts = new Map();
  let defused = 0;
  let heldBack = 0;
  let facing = null;
  let edge = null;
  let pressedAt = -Infinity;
  let game = null;
  let since = [];
  const presses = [];

  async function defuse(gameVia = null) {
    const ahead = facing === 'left' ? ['left', 'right'] : ['right', 'left'];
    const depth = edge === 'top' ? ['down'] : edge === 'bottom' ? ['up'] : ['up', 'down'];
    const slot = [...depth, ...ahead]
      .find((s) => s !== combo.via() && s !== gameVia && bindings[s] && !down.has(bindings[s]) && !runs(bindings[s]));
    if (!slot) return;
    defused++;
    const wait = FRAME_MS - (Date.now() - pressedAt);
    if (wait > 0) await sleep(wait);
    await press(bindings[slot], { intended: true });
    await sleep(FRAME_MS);
    await release(bindings[slot]);
  }

  const runs = (code) => ['left', 'right'].includes(slotOf.get(code))
    && Date.now() - (releasedAt.get(code) ?? -Infinity) < DOUBLE_TAP_MS;

  async function press(code, { intended = false, again = false } = {}) {
    if (!allowed.has(code) || down.has(code)) return;
    if (!again && runs(code)) { heldBack++; return; }
    const slot = slotOf.get(code);
    if (!intended && (slot === 'jump' || slot === 'attack')) {
      const wait = FRAME_MS - (Date.now() - pressedAt);
      if (wait > 0) await sleep(wait);
    }
    const read = game ? replayReader([...game.map((c) => SLOT_OF_CODE[c]), ...since]) : null;
    const gameFires = !!read && read.stage === 2 && (slot === 'attack' || (slot === 'jump' && read.via !== 'jump'));
    if (!intended && (combo.completes(slot) || gameFires)) {
      await defuse(read?.via ?? null);
    }
    since.push(slot);
    if (!(Date.now() - (releasedAt.get(code) ?? -Infinity) < FRAME_MS)) {
      combo.press(slot);
      presses.push({ slot, at: Date.now() });
      if (presses.length > 8) presses.shift();
    }
    down.add(code); dispatched++;
    keyDownCounts.set(code, (keyDownCounts.get(code) ?? 0) + 1);
    pressedAt = Date.now();
    await cdp.keyEvent('keyDown', code);
  }

  async function release(code) {
    if (!down.has(code)) return;
    releasedAt.set(code, Date.now());
    down.delete(code); dispatched++;
    await cdp.keyEvent('keyUp', code);
  }

  return {
    async hold(codes = [], { again = false } = {}) {
      const want = new Set(codes.filter((c) => allowed.has(c)));
      const work = [];
      for (const c of down) if (!want.has(c) && !releasing.has(c)) work.push(release(c));
      for (const c of want) work.push(press(c, { again }));
      await Promise.all(work);
    },

    async tap(code, ms = TAP_MS, { intended = false, again = false } = {}) {
      if (releasing.has(code)) return false;
      if (!again && runs(code) && !down.has(code)) { heldBack++; return false; }
      await press(code, { intended, again });
      releasing.set(code, setTimeout(() => { releasing.delete(code); release(code); }, ms));
      return down.has(code);
    },

    dispatchCount(code) { return keyDownCounts.get(code) ?? 0; },

    async quickDouble(code) {
      if (!allowed.has(code)) return;
      if (releasing.has(code)) { clearTimeout(releasing.get(code)); releasing.delete(code); }
      await release(code);
      await press(code, { again: true });
      await release(code);
      await press(code, { again: true });
    },

    async doubleTap(code, gapMs = 60) {
      await press(code, { again: true });
      await sleep(gapMs);
      await release(code);
      await sleep(gapMs);
      await press(code, { again: true });
    },

    async releaseAll() {
      for (const t of releasing.values()) clearTimeout(t);
      releasing.clear();
      await Promise.all([...down].map(release));
    },

    set facing(dir) { facing = dir; },

    set edge(side) { edge = side; },

    set gameKeys(codes) {
      if (!Array.isArray(codes)) return;
      game = codes.slice(-4);
      since = [];
    },

    get stats() { return { dispatched, defused, heldBack, down: [...down] }; },

    get unseen() {
      const now = Date.now();
      return [...new Set([...down, ...[...releasedAt].filter(([, at]) => now - at < FRAME_MS).map(([c]) => c)])];
    },

    holdsDirection() { return ['up', 'down', 'left', 'right'].some((s) => bindings[s] && down.has(bindings[s])); },

    async unstick() {
      for (const s of ['up', 'down', 'left', 'right']) {
        const c = bindings[s];
        if (c && !down.has(c) && !releasing.has(c)) await cdp.keyEvent('keyUp', c);
      }
    },

    get input() {
      const now = Date.now();
      const done = combo.fired();
      return {
        held: [...down].map((c) => slotOf.get(c)),
        recent: presses.filter((p) => now - p.at < RECENT_MS).map((p) => p.slot),
        facing,
        combo: { stage: combo.stage(), via: combo.via(),
                 fired: done && now - done.at < COMBO_SHOWN_MS ? { via: done.via, last: done.last } : null },
      };
    },
  };
}

