/**
 * The ask as the local student reads it, made from the teacher's ask: the same cuts that make its training copy
 * (../local-model-bench/scripts/train_vela.py: `strip_short`, `ALWAYS`, `LEARNED`, `student_state`), so the text it
 * plays on is the text it was trained on by construction. Before 2026-11-19 the student played from its own branch of
 * the harness (exp/student-1105), whose text was written apart from the teacher's and drifted from its training copy;
 * the user, 2026-11-19: "one shared harness and the adapter for local vs cloud ... i don't want copies of the same
 * things".
 *
 * As the student plays (train_vela.py's --select-lean, the split its checkpoint is picked on): the learned sentences
 * out, no move list for a taught fighter, the MP cost kept (--price-out is a training-only cut). A change to a pattern
 * here is a change to train_vela.py too.
 */

/** The harness's MP-short sentence (options.mjs `mpLine` and the hold's transform line), up to its full stop. */
const SHORT = / ?You are \d+ short, and a special does not start without its MP: picked now, [^.]*\./g;

/** Always out of the student's copy (train_vela.py `ALWAYS`, with its reasons there). */
const ALWAYS = [
  / ?It is a ball-breaker: it wipes out any enemy ball it meets and carries on\./g,
  / ?It is a piercing ball: it goes through normal enemy balls, wiping them out, and no punch or kick sends it back; only a ball-breaker stops it\./g,
  / ?It is a normal ball: an enemy normal ball and it wipe each other out, and an enemy punch or kick (?:sends it back at you|makes it vanish)\./g,
  / ?Damage is \d+[^.]*\./g,
  / ?The enemy (?:is lying on the ground and cannot be hit until it stands up|is in the air close by and lands before this arrives|is falling and cannot be hit until it lands and stands up|cannot be hit right now), so this would miss(?: now)?\./g,
  / ?You are well ahead, \d+ HP to the enemy's \d+: [^.]*\./g,
  / ?Your block goes up by itself against what is coming at you on your line: [^.]*\./g,
  / ?It stops the coming ball before it reaches you, ahead of your automatic block, so it beats blocking the ball\./g,
  / ?Short of its MP it does not start: block the coming ball instead\./g,
  / ?It only works below \d+ HP\./g,
  / MP you have \d+\./g,
  / HP you have \d+(?:; the enemy has \d+)?\./g,
  / ?Henry's flute has lifted you: [^.]*\./g,
  / ?Combo for [A-Z][a-z]+: .*?That is the combo\./g,
  / ?(?:The enemy is past your ball special's reach|You have less than the \d+ MP your ball special needs), so it cannot hit the enemy from here\./g,
  / ?This takes you across the \d+ between you in \d+ ticks(?:; walking there takes about \d+)?\./g,
  / ?The enemy is drinking and cannot hit back until it stops \(drinks last about 30 to 80 ticks\)(?:, and [^.]*)?\./g,
  / ?You land \d+ from it: [^.]*\./g,
  // The teacher's note on the enemy's ground fire (policies.mjs, 2026-11-19): the student was never trained on it.
  / ?You are standing in the enemy's ground fire: [^.]*\./g,
  // The defend option's heavy and unblockable hits (options.mjs, 2026-11-19): not in any training copy yet.
  / ?What is coming at you now (?:goes through a block: blocking it stops nothing|is a heavy hit: blocked, it breaks even a fresh guard, and the hit after it lands in full while you stagger)\./g,
];

/** Learned, out as the student plays (train_vela.py `LEARNED`, out of half its training asks). */
const LEARNED = [
  [/ ?(?:Its hits add up to knock the enemy down|Knocks the enemy down in one hit), which stops its attack and buys time\./g, ''],
  [/ ?Its hits stagger a fresh enemy but do not add up to knock it down\./g, ''],
  [/ ?Only staggers a fresh enemy; it goes down after a second quick hit\./g, ''],
  [/, reaching about \d+/g, ''],
  [/^((?:MP cost \d+\. (?:MP you have \d+\. )?)?(?:HP cost [^.]*\. )?)[^.]+\. (?=It hits \d+ ticks after the keys)/g, '$1'],
  [/, about 11 ticks each\. The 5th punch ends the hold: the enemy falls beside you and stands up about 38 ticks later\./g, '.'],
  [/ Four punches and then a throw deal \d+ in all; five punches deal \d+\./g, ''],
];

/** The questions about the fight, whose texts get every cut; the rest lose only the MP-short sentence. */
const FIGHT = new Set(['action', 'if_blocked', 'on_landing']);

/** The fighters the fact school taught (train_vela.py --taught): their move list is left out of the state. */
export const TAUGHT = new Set(['Henry', 'Woody', 'Davis', 'Louis', 'Firen', 'Freeze', 'Dennis', 'Deep', 'John', 'Rudolf']);

const stripShort = (text) => (typeof text === 'string' ? text.replace(SHORT, '') : text);

/**
 * An option or instruction of a fight question as the student reads it (train_vela.py `student_text`, lean). The dash
 * attack loses what it does with the learned sentences, and says it in one line instead, as on the student's branch
 * since 2026-11-18 (no student was trained on it). Against the branch's text, 7 options of 2,222 recorded asks differ:
 * the branch kept what six leaping specials and Firen's explosion do, which the lean copy cuts (training showed both
 * copies, --drop-text 0.5).
 */
export function studentText(text, name = null) {
  let t = stripShort(text);
  if (typeof t !== 'string') return t;
  for (const r of ALWAYS) t = t.replace(r, '');
  for (const [r, to] of LEARNED) t = t.replace(r, to);
  if (name === 'dash_attack' && !/In reach: no run/.test(t)) t = t.replace(/(It hits \d+ ticks after the keys\.)/, '$1 Run, then jump forward and strike in the air.');
  return t;
}

/** The state as the student reads it (train_vela.py `student_state`): names first, no list for a taught enemy. */
function studentState(state, arena) {
  if (!state || typeof state !== 'object') return state;
  const out = { ...state };
  if (state.me && arena?.me?.name) out.me = { name: arena.me.name, ...state.me };
  if (Array.isArray(state.threats)) {
    out.threats = state.threats.map((t, i) => {
      const name = arena?.threats?.[i]?.name;
      const row = name ? { name, ...t } : { ...t };
      if (TAUGHT.has(name)) delete row.special_moves;
      return row;
    });
  }
  return out;
}

/** The student's copy of one ask: `{ state, questions }`, the teacher's as built by policies.mjs. */
export function studentCopy({ state, questions, arena }) {
  const qs = {};
  for (const [id, q] of Object.entries(questions ?? {})) {
    const cut = FIGHT.has(id) ? (v, k) => studentText(v, k) : stripShort;
    qs[id] = { ...q, ...(q.instructions != null && { instructions: FIGHT.has(id) ? studentText(q.instructions) : q.instructions }),
      ...(q.criteria && { criteria: Object.fromEntries(Object.entries(q.criteria).map(([k, v]) => [k, cut(v, k)])) }) };
  }
  return { state: studentState(state, arena), questions: qs };
}
