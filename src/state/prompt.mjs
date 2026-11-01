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
 * what the force field between you does. Facts only: no option is told it is
 * the better one. On 160 recorded asks (offline bench, elephant 9b,
 * 2026-11-01) the MP-first wording with every special on the menu fired an
 * unaffordable special 1% of the time.
 */

const PROMPT_VERSIONS = ['v1', 'v2'];

let version = 'v1';

export function setPromptVersion(v) {
  if (!PROMPT_VERSIONS.includes(v)) throw new Error(`unknown --prompt ${v}; ${PROMPT_VERSIONS.join(' or ')}`);
  version = v;
}

export const promptVersion = () => version;
