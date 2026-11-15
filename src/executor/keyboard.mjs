/**
 * Key state for the harness's player slot.
 *
 * `cdp.key()` presses and releases in one await, which is right for a menu and
 * wrong for a fight: walking means holding a direction across many ticks while
 * the loop keeps reading and deciding. So this tracks what is currently down
 * and each tick is told what *should* be down, rather than being told to press.
 *
 * Only keys in `bindings` are ever dispatched, so a bug here cannot reach the
 * humans' slots.
 */

import { setTimeout as sleep } from 'node:timers/promises';

/**
 * Fallback only. The slot's real keys live in the game's own settings and are
 * read back with `readBindings`; a hardcoded map is what let the harness press
 * `Numpad*` against a slot bound to `KeyI`/`KeyK`, so every log line claimed an
 * attack while the fighter stood still.
 */
export const P4_KEYS = {
  up: 'KeyI', down: 'Comma', left: 'KeyJ', right: 'KeyL',
  attack: 'KeyK', jump: 'Space', defend: 'Period',
};

/**
 * Per player, the game stores ten key codes in this order; the last three are
 * unused. Confirmed in game — P1's fifth entry is `Enter`, which is what joins a
 * slot on the character-select screen.
 */
export const BINDING_SLOTS = ['up', 'down', 'left', 'right', 'attack', 'jump', 'defend', 'x1', 'x2', 'x3'];
const SEP = String.fromCharCode(0xa9); // ©

/**
 * The game's key-binding entry in `localStorage`. Its key is obfuscated, so it
 * is found by its value, which always starts with `P1©`.
 */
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

/** `P1©ArrowUp©…©P2©…` as `{ P1: { up: 'ArrowUp', … }, … }`, and back. */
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

/**
 * The keys the game will actually listen for, read from its `localStorage`
 * binding entry rather than assumed. Assumed keys fail silently: the press is
 * dispatched, nothing moves, and the telemetry still shows the intended action.
 */
export async function readBindings(cdp, player = 'P4') {
  const keys = decodeBindings(await (await bindingStore(cdp)).read())[player];
  if (!keys) throw new Error(`no bindings for ${player}`);
  return Object.fromEntries(BINDING_SLOTS.slice(0, 7).map((s) => [s, keys[s]]));
}

/** A tap shorter than a game frame can fall between two samples. */
const TAP_MS = 100;
/** Long enough for the game to read a press in an earlier frame than the next one. */
const FRAME_MS = 50;
/** How long a press stays on the overlay's key line, and a completed combo on its combo line. */
const RECENT_MS = 600;
const COMBO_SHOWN_MS = 1000;
/**
 * How long after a left or right is let go pressing it again can start a
 * run. Across 165 runs a re-press 1 tick after letting go ran 34 of 105 times
 * (32%), after 2-5 ticks 12 of 81 (15%), after 6-12 ticks 0 of 73
 * (scratch/tap-gap-runs.mjs, 2026-09-30): 6 ticks at 30 a second.
 */
const DOUBLE_TAP_MS = 200;

/**
 * The game's special-move reader, as px.js writes it (`sg`, `hg` and their
 * siblings). A Defend press arms it; the next press, if it is a direction or
 * Jump, advances it; an Attack or Jump after that fires the special. Any other
 * press in between resets it, and nothing else does: there is no timeout, so a
 * Defend from a block two seconds ago is still armed (measured: Defend, 2 s,
 * Forward, Attack fired Henry's blastpush).
 *
 * The harness presses Defend constantly (every block) and then a direction (a
 * turn, a dodge step) and then Attack or Jump, which is exactly that sequence.
 * The runs paid for it: 150-350 MP at a time spent on specials nobody chose,
 * one of them Henry's 350-MP flute in the middle of a dodge.
 */
function comboReader() {
  // Starts armed: whatever pressed keys before the harness took over (the input
  // check ends on Defend) is unknown, and the first run with the guard fired a
  // blastpush off exactly that press.
  let stage = 1;
  let via = null;
  let last = null; // the previous press, for two landing in one frame
  let fired = null; // the last combo completed, for the overlay
  const completes = (slot) => stage === 2
    && (slot === 'attack' || (slot === 'jump' && via !== 'jump'));
  return {
    /** Whether pressing `slot` now would fire a special. */
    completes,
    via: () => via,
    stage: () => stage,
    fired: () => fired,
    press(slot, at = Date.now()) {
      const sameFrame = last && at - last.at < FRAME_MS;
      const before = last;
      last = { slot, at };
      if (slot === 'defend') {
        // A direction read in the same frame as Defend advances the reader
        // too: the game arms and advances in one pass.
        if (sameFrame && before.slot !== 'attack' && before.slot !== 'defend') { stage = 2; via = before.slot; }
        else { stage = 1; via = null; }
        return;
      }
      if (stage === 1 && slot !== 'attack') { stage = 2; via = slot; return; }
      // Two directions landing in the frame that advanced the reader do not
      // reset it: the game advances and then only resets on a press newer
      // than that frame. Walking diagonally after a block fired one this way.
      if (stage === 2 && sameFrame && slot !== 'attack' && slot !== 'jump') return;
      if (completes(slot)) fired = { via, last: slot, at };
      stage = 0; via = null;
    },
  };
}

/**
 * px.js `P3` codes, as slots. The game's team commands, read from the last
 * four of these (D D D D "Stay", D A D A "Move", D J D J "Come here"), are
 * switched off in the game itself (px.js, 2026-11-07; the original is
 * px.js.pre-noshout), so no press is spent breaking them up.
 */
const SLOT_OF_CODE = { 9: 'defend', 0: 'jump', 5: 'attack', 8: 'up', 2: 'down', 4: 'left', 6: 'right' };

/**
 * The special reader replayed over the game's own press history and the
 * presses sent since it was read: `{ stage, via }` as in `comboReader`. Our
 * count alone took Up and Defend sent in one tick as Defend-Up, where the
 * game had read Up first; the Right of a jump back 15 ticks later then reset
 * our reader but advanced the game's, and its Jump fired Davis's jumphit
 * (2026-10-04T20-16-52, tick 2011; note at 894).
 */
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
  const releasing = new Map(); // code -> timer, for taps in flight
  const combo = comboReader();
  const releasedAt = new Map(); // code -> when it last went up
  let dispatched = 0;
  let defused = 0;
  let heldBack = 0;
  let facing = null;
  let edge = null; // 'top' or 'bottom' when the fighter stands by a depth edge
  let pressedAt = -Infinity; // when the last key went down
  // The game's own press history, read each tick, and every press sent since:
  // a key let go for one game frame (33 ms) is a new press to the game, but
  // under FRAME_MS (50) it is not counted here.
  let game = null;
  let since = [];
  const presses = []; // the last presses the reader counted, for the overlay

  /**
   * Resets an armed special reader with one press of a direction it is not
   * waiting for, a frame ahead of the press that would have fired it.
   *
   * A depth key first, then the way the fighter faces: a tap the other way
   * turns it. Pressing left against a reader armed on Down turned Henry away
   * from Rudolf, and the arrow that followed flew the wrong way.
   *
   * Not toward a depth edge the fighter stands by: each depth tap steps it
   * about 7, and the Down taps of the defuse added to Firen's walk into the
   * bottom edge (2026-11-10T23-47-58).
   */
  async function defuse(gameVia = null) {
    const ahead = facing === 'left' ? ['left', 'right'] : ['right', 'left'];
    const depth = edge === 'top' ? ['down'] : edge === 'bottom' ? ['up'] : ['up', 'down'];
    const slot = [...depth, ...ahead]
      .find((s) => s !== combo.via() && s !== gameVia && bindings[s] && !down.has(bindings[s]) && !runs(bindings[s]));
    if (!slot) return;
    defused++;
    // Not in the game frame of another press: a reader armed on Defend took
    // Right and Up in one frame as Right alone, stayed armed, and the jump
    // that followed fired Freeze's Down_punch facing away from Dennis (note
    // 2026-10-05T19-48-16, tick 1082).
    const wait = FRAME_MS - (Date.now() - pressedAt);
    if (wait > 0) await sleep(wait);
    await press(bindings[slot], { intended: true });
    await sleep(FRAME_MS);
    await release(bindings[slot]);
  }

  /** Whether pressing this key now would be a double-tap, which the game reads as a run. */
  const runs = (code) => ['left', 'right'].includes(slotOf.get(code))
    && Date.now() - (releasedAt.get(code) ?? -Infinity) < DOUBLE_TAP_MS;

  /**
   * `again`: the press may be a double-tap on purpose (a run, a roll, a
   * special's Forward). Any other left or right let go inside DOUBLE_TAP_MS
   * is not pressed; the stance asks for it again next tick. Accidental runs
   * carried Henry into Davis (2026-09-30). This covers every press the harness
   * makes, which is why it sits here and not in the stances.
   */
  async function press(code, { intended = false, again = false } = {}) {
    if (!allowed.has(code) || down.has(code)) return;
    if (!again && runs(code)) { heldBack++; return; }
    const slot = slotOf.get(code);
    // A Jump or Attack read in the same game frame as a direction completes a
    // reader armed before that direction: px.js (`ng` and its siblings) checks
    // the last key before it resets on a newer press. Both readers here count
    // the direction as a reset, so the Jump goes a frame later, where it is one.
    // Measured in game (2026-11-11): Defend, a step, 1.2 s, then the jump back's
    // direction and Jump together fired Firen's fire run in 4 of 4 and through
    // this keyboard in 2 of 2; with the Jump 70 ms later, a jump every time.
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
    // A key let go and pressed again inside one frame never looks up to the
    // game, so it is no new press and does not reset the reader. Counted as
    // one, it hid an armed Defend-Forward: a special cut off by a new answer
    // left the stance holding Forward, and the next arrow fired a 150-MP
    // blastpush.
    if (!(Date.now() - (releasedAt.get(code) ?? -Infinity) < FRAME_MS)) {
      combo.press(slot);
      presses.push({ slot, at: Date.now() });
      if (presses.length > 8) presses.shift();
    }
    down.add(code); dispatched++;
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
    /** The full set of keys that should be held right now; everything else lifts. */
    async hold(codes = [], { again = false } = {}) {
      const want = new Set(codes.filter((c) => allowed.has(c)));
      const work = [];
      for (const c of down) if (!want.has(c) && !releasing.has(c)) work.push(release(c));
      for (const c of want) work.push(press(c, { again }));
      await Promise.all(work);
    },

    /**
     * A momentary press, released on its own. Ignored while one is in flight.
     * `intended` marks a press that is part of a special on purpose.
     */
    async tap(code, ms = TAP_MS, { intended = false, again = false } = {}) {
      if (releasing.has(code)) return false;
      if (!again && runs(code) && !down.has(code)) { heldBack++; return false; }
      await press(code, { intended, again });
      releasing.set(code, setTimeout(() => { releasing.delete(code); release(code); }, ms));
      return down.has(code);
    },

    /**
     * A double-tap inside one frame, left held. px.js counts
     * a press that follows a press and a release of the same key within 2
     * frames as a double-tap (`G0`), so the run starts on the next frame,
     * where the 60 ms press and 60 ms gap took about 4.
     */
    async quickDouble(code) {
      if (!allowed.has(code)) return;
      if (releasing.has(code)) { clearTimeout(releasing.get(code)); releasing.delete(code); }
      await release(code);
      await press(code, { again: true });
      await release(code);
      await press(code, { again: true });
    },

    /** Two quick taps then a hold — how the game reads a run or a dash. */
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

    /** Which way the fighter faces, read each tick, so a defuse does not turn it. */
    set facing(dir) { facing = dir; },

    /** The depth edge the fighter stands by ('top', 'bottom' or null), read each tick. */
    set edge(side) { edge = side; },

    /** The game's press history (px.js `P3`), read each tick. */
    set gameKeys(codes) {
      if (!Array.isArray(codes)) return;
      game = codes.slice(-4);
      since = [];
    },

    get stats() { return { dispatched, defused, heldBack, down: [...down] }; },

    /**
     * The keys held, and the keys let go under a frame ago: the game has not seen those up yet, so a press of one now
     * is no new press. Louis's 1000-foot kick came out as a plain jump this way: the turn's Left tap let go just before
     * Defend, Left and Jump went in, and the game's press history got only Defend and Jump (2026-11-15T22-01-08, tick 183;
     * 2026-11-12T23-17-13, tick 603). 8 of 38 specials begun with their direction just down missed, against 9 of 607.
     */
    get unseen() {
      const now = Date.now();
      return [...new Set([...down, ...[...releasedAt].filter(([, at]) => now - at < FRAME_MS).map(([c]) => c)])];
    },

    /** Whether a direction key is down by our hand now. */
    holdsDirection() { return ['up', 'down', 'left', 'right'].some((s) => bindings[s] && down.has(bindings[s])); },

    /**
     * A key-up for every direction we do not hold. The game holds a key until
     * it reads a key-up for it (px.js `keyup` listener). Firen walked with none
     * of ours down for 241 ticks into the bottom edge, and his Up presses did
     * not move him (2026-11-10T23-47-58 from tick 627; the user's note at 865).
     */
    async unstick() {
      for (const s of ['up', 'down', 'left', 'right']) {
        const c = bindings[s];
        if (c && !down.has(c) && !releasing.has(c)) await cdp.keyEvent('keyUp', c);
      }
    },

    /**
     * For the overlay, as slots: the keys held now, the presses of the last
     * RECENT_MS (a tap between two redraws is otherwise never seen), and the
     * special reader's stage, with the combo it last completed for COMBO_SHOWN_MS.
     */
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

