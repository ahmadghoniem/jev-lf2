/**
 * The asks are written one way, the way the local students were trained: v5, the default since 2026-11-02. v1 to v4
 * (the facts in the state, the fact-only notes, the grouped specials) were tried on the hosted models and left this
 * branch with them on 2026-11-07, the user: "this branch is only for the local student model so the harness codebase
 * needs to be as minimal as possible". Main's prompt.mjs keeps every version and its history.
 *
 * What v5 changed last: the fall is told without a push toward the flip. The note "The flip has to be pressed within
 * the next few ticks" is gone, and staying down no longer says the stage edge keeps you within N of the enemy: that
 * holds for the flip's landing, but the enemy moves while you lie. Scripted, Henry knocked down 80 from Rudolf, 8
 * times each (scratch/flip-test/henry-rudolf-escape.log): staying down lost 0 HP in the 30 ticks after getting up and
 * was hit in 3 of 8 within 120 ticks; the flip lost 41 in 30 ticks and was hit in 8 of 8.
 */

/**
 * Written in each run's manifest. v6 (2026-11-07, run E): the situation notes say the fact without the advice after
 * it, the block question is asked only with the enemy within 110, and the text run E learned is left out (what a
 * melee move does and how far it reaches, whether it knocks down, the hold's fixed timings). Main's v6 also writes a
 * note when well ahead, which only the teacher reads.
 */
/*
 * v7 (run F, 2026-11-08): v6 with three state lines, `open_ticks` and `bottle` in each enemy's entry and
 * `about_to_land` for our own shot in flight (`semanticState` in arena.mjs). Run E plays v6, the default until run F
 * is trained; `--prompt v7` (play.mjs) plays run F's asks.
 */
const VERSIONS = ['v6', 'v7'];
let version = 'v6';
export function setPromptVersion(v) {
  if (!VERSIONS.includes(v)) throw new Error(`unknown --prompt ${v}; ${VERSIONS.join(' or ')}`);
  version = v;
}
export const promptVersion = () => version;

/** The enemy's open ticks and bottle, and our own shot about to land, in the state (v7). */
export const stateLines = () => version === 'v7';

/** Tick counts from the game data with no "about", and the answer's own wait as a number of its own (v7). */
export const exactTicks = () => version === 'v7';

/** Rudolf's turn in a hold goes in at once, at whichever punch it is picked, instead of after the 4th (v7). */
export const turnAtOnce = () => version === 'v7';

/** Two walks where the walk stopped by itself just outside the enemy's reach: stop there, or close in to punch (v7). */
export const twoWalks = () => version === 'v7';

/** No filter for a drinking enemy, and no "to heal", since beer gives only MP (v7; taught by quiz and asks). */
export const drinkTaught = () => version === 'v7';

/** A ball coming at us is not called unstoppable (v7; the teacher's asks also say what the automatic block does). */
export const blockNotes = () => version === 'v7';

/** The jump back and the roll give facts only: when each leaves the enemy's reach, in ticks after the keys (v7). */
export const evadeFacts = () => version === 'v7';

/** A special's price line gives the cost only: the MP and HP it is weighed against are read from the state (v7). */
export const numbersInState = () => version === 'v7';
