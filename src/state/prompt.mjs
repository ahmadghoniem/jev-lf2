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

/** Written in each run's manifest. */
export const promptVersion = () => 'v5';

/** Each special is its own option on the action question, never grouped (`nest.mjs`). */
export const specialsAlone = () => true;
