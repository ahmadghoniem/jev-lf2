/**
 * Which way the asks are written. One process plays one version, set once by
 * `--prompt` (scripts/play.mjs, scripts/replay-asks.mjs) and written in the
 * run's manifest.
 *
 * v1: the facts an option depends on sit in the state at the top (MP "201 of
 * 500", the balls and force fields in `danger`), each option says only its own
 * price, and a special the bar cannot pay for is left off the menu (rule `mp`).
 *
 * v2 (the user, 2026-11-01: "the model is right now deemed not good at deriving
 * it from the state", and taking options off the menu turns the choice into an
 * if-else): every special stays on the menu, and each option carries the facts
 * it depends on. A special starts "MP cost N. MP you have M." and, when the bar
 * is short, says what picking it now does. A ball option says what it does to
 * the enemy ball coming at you on your line, and the moves toward the enemy say
 * what the force field between you does. A fall says what each way out ends
 * in, and how near the enemy at the stage edge (`fallFacts`). Facts only: no option is told it is
 * the better one. On 160 recorded asks (offline bench, elephant 9b,
 * 2026-11-01) the MP-first wording with every special on the menu fired an
 * unaffordable special 1% of the time.
 *
 * v3: v2's options with v1's situation notes, advice included. In 3 games
 * each (Henry v John, CRAZY, 2026-11-01) v2 took 501 HP a game to v1's 196,
 * most of it from punches while it jumped or rolled away at close range,
 * where v1's notes say "hitting it first is the faster answer". v3 tests
 * whether the notes' advice, rather than the inlined facts, made the difference.
 *
 * v4: v3, with each special offered on the action question by itself rather
 * than all of them inside one "special_move" option (`nest.mjs`). v1 drops the
 * specials the bar cannot pay for, so at 150 to 199 MP blastpush is the only
 * one and stands alone; v3 keeps three, always grouped. On 100 recorded Henry
 * asks with MP 150 or more (scratch/v2/menu.mjs, elephant 9b, 2026-11-01) a
 * special was picked 55 times as v1, 35 as v3 and 56 as v4, and v4 picked
 * none the bar could not pay for. In games (CRAZY, 2026-11-01, alternating)
 * v4 won 6 of 10 to v1's 7 of 10, over Henry v John and six other pairs, and
 * fired a special more often than v1 once MP covered the cheapest one on all
 * six other fighters.
 *
 * v5: v4, with the fall told without a push toward the flip. The note "The
 * flip has to be pressed within the next few ticks" is gone, and staying down
 * no longer says the stage edge keeps you within N of the enemy: that holds
 * for the flip's landing, but the enemy moves while you lie. Scripted, Henry
 * knocked down 80 from Rudolf, 8 times each
 * (scratch/flip-test/henry-rudolf-escape.log): staying down lost 0 HP in the
 * 30 ticks after getting up and was hit in 3 of 8 within 120 ticks; the flip
 * lost 41 in 30 ticks and was hit in 8 of 8. Offline, with the edge sentence
 * on both options, staying down was picked 0 of 160 times
 * (scratch/v2/edge-fall.mjs). The default since 2026-11-02.
 */

const PROMPT_VERSIONS = ['v1', 'v2', 'v3', 'v4', 'v5'];

let version = 'v5';

export function setPromptVersion(v) {
  if (!PROMPT_VERSIONS.includes(v)) throw new Error(`unknown --prompt ${v}; ${PROMPT_VERSIONS.join(' or ')}`);
  version = v;
}

export const promptVersion = () => version;

/** Every special stays on the menu and the options carry their facts (v2 to v5). */
export const inlinesFacts = () => version !== 'v1';

/** The situation notes keep their advice after the fact (v1, v3, v4, v5). */
export const notesAdvise = () => version !== 'v2';

/** Each special is its own option on the action question, never grouped (v4, v5). */
export const specialsAlone = () => version === 'v4' || version === 'v5';

/** The fall carries no urgency note, and staying down no edge sentence (v5). */
export const fallPlain = () => version === 'v5';
