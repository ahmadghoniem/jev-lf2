/**
 * Which way the asks are written: v7, the only version since 2026-11-19, for every model (the user, 2026-11-19: one
 * harness for the local student and the hosted models, "Keep v7"). Set by `--prompt` (scripts/play.mjs,
 * scripts/replay-asks.mjs) and written in the run's manifest, so older runs still say which version they played.
 *
 * What the earlier versions were, kept here since their runs are still on disk (the code is in git history, last at
 * a9fca37):
 * - v1: the facts in the state, each option only its own price, a special the bar cannot pay for left off the menu.
 * - v2 (2026-11-01): every special on the menu, each option with the facts it depends on, fact-only notes.
 * - v3: v2's options with v1's notes, advice included. v4: each special its own option (not grouped).
 * - v5 (main's default 2026-11-02 to 2026-11-19, elephant's games): the fall told without a push toward the flip.
 * - v6 (run E, 2026-11-07): the situation notes as facts, without the advice (cut to the fact, 36 of 150 of Drex Max's
 *   picks moved, where asking twice moved none: scratch/advice-cut-test.mjs); teacher-only notes for spending when
 *   well ahead and the block question only with the enemy near.
 * - v7 (run F, 2026-11-08): v6 with the state lines `open_ticks`, `bottle` and `about_to_land`, exact tick counts, two
 *   walks, Rudolf's turn at any punch, no drinking filter, the ball notes for the teacher, and the jump back and roll as
 *   facts.
 * The grouped asks of the hosted models (a "melee_attack" or "special_move" kind, then which one; nest.mjs) went with
 * v5: every model reads one flat menu, as the students were trained.
 */

const VERSIONS = ['v7'];
let version = 'v7';

export function setPromptVersion(v) {
  if (!VERSIONS.includes(v)) throw new Error(`unknown --prompt ${v}; only ${VERSIONS.join(', ')} (earlier versions are in git history, a9fca37)`);
  version = v;
}

export const promptVersion = () => version;
