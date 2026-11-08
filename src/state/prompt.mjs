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
 *
 * v6, for the teacher's labels of the local student's next round (2026-11-07): v5 with the situation notes in their
 * fact-only wording (v2's). Asked of Drex Max on 150 recorded asks, the advice moved 36 picks where asking twice
 * moved none; "This is the time to press it: close in and hit" alone moved 18 of its 45
 * (scratch/advice-cut-test.mjs). Two notes are added for the teacher only, which the student's copy leaves out
 * (`train_vela.py`): when well ahead, that this is the time to spend on a special that lands (`spendAhead`), and
 * the block question is asked only with the enemy near enough for a strike from the block to land
 * (`blockStrikeNear`).
 */

/*
 * v7, for run F (2026-11-08): v6 with three state lines the user agreed on 2026-11-08, `open_ticks` and `bottle` in
 * each enemy's entry and `about_to_land` for our own shot in flight (`semanticState` in arena.mjs).
 */
const PROMPT_VERSIONS = ['v1', 'v2', 'v3', 'v4', 'v5', 'v6', 'v7'];

let version = 'v5';

export function setPromptVersion(v) {
  if (!PROMPT_VERSIONS.includes(v)) throw new Error(`unknown --prompt ${v}; ${PROMPT_VERSIONS.join(' or ')}`);
  version = v;
}

export const promptVersion = () => version;

/** Every special stays on the menu and the options carry their facts (v2 to v5). */
export const inlinesFacts = () => version !== 'v1';

/** The situation notes keep their advice after the fact (v1, v3, v4, v5). */
export const notesAdvise = () => version !== 'v2' && version !== 'v6' && version !== 'v7';

/** Each special is its own option on the action question, never grouped (v4, v5, v6). */
export const specialsAlone = () => version === 'v4' || version === 'v5' || version === 'v6' || version === 'v7';

/** The fall carries no urgency note, and staying down no edge sentence (v5, v6). */
export const fallPlain = () => version === 'v5' || version === 'v6' || version === 'v7';

/** Well ahead, a note says this is the time to spend on a special that lands (v6, the teacher's asks only). */
export const spendAhead = () => version === 'v6' || version === 'v7';

/** The block question only with the enemy near enough for a strike from the block to land (v6). */
export const blockStrikeNear = () => version === 'v6' || version === 'v7';

/** The enemy's open ticks and bottle, and our own shot about to land, in the state (v7, run F). */
export const stateLines = () => version === 'v7';

/** Tick counts from the game data with no "about", and the answer's own wait as a number of its own (v7, run F). */
export const exactTicks = () => version === 'v7';

/** Rudolf's turn in a hold goes in at once, at whichever punch it is picked, instead of after the 4th (v7, run F). */
export const turnAtOnce = () => version === 'v7';

/** Two walks where the walk stopped by itself just outside the enemy's reach: stop there, or close in to punch (v7, run F). */
export const twoWalks = () => version === 'v7';

/** No filter for a drinking enemy, and no "to heal", since beer gives only MP (v7, run F; taught by quiz and asks). */
export const drinkTaught = () => version === 'v7';

/**
 * A ball coming at us is not called unstoppable, and the teacher is told what the automatic block does with it and
 * which specials stop it and go ahead of the block (v7, run F; those two sentences in the teacher's asks only).
 */
export const blockNotes = () => version === 'v7';

/**
 * The jump back and the roll give facts only: when each leaves the enemy's reach, in ticks after the keys, and the
 * enemy's punch reach and quickest hit, with no advice on when to use them (v7, run F).
 */
export const evadeFacts = () => version === 'v7';
