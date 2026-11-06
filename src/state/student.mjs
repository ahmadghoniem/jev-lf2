// The ask as the local students of 2026-11-05 read it (../local-model-bench/scripts/train_vela.py, `student_state` and
// `strip_short`). They learned from Drex Max's answers with two changes to their own copy of each ask:
//   - the fighters' names in the state: `name` first in `me` and in each of the three nearest threats;
//   - no "You are N short" sentence in the options: the option keeps its "MP cost N." line, and the student
//     learned from the MP pairs to tell a special it can pay for from one it cannot (the user, 2026-11-05).
// With `noList`, the enemy's move list is left out for a fighter the fact school taught (train_vela.py --taught),
// as in the half of the training asks that had no list; every other fighter keeps its list.
// The elephant student (2026-11-03) read the ask as Drex does, so it is served from main, which has none of this.

const SHORT = / ?You are \d+ short, and a special does not start without its MP: picked now, [^.]*\./g;
export const TAUGHT = new Set(['Henry', 'Woody', 'Davis', 'Louis', 'Firen', 'Freeze', 'Dennis', 'Deep', 'John', 'Rudolf']);

/** The fighters' names in the order the state lists them: ours, then the three nearest threats. */
export const namesOf = (arena) => ({ me: arena?.me?.name, threats: (arena?.threats ?? []).slice(0, 3).map((t) => t.name) });

export function studentState(state, names, { noList = false } = {}) {
  if (!state || typeof state !== 'object' || !names) return state;
  const out = { ...state };
  if (state.me && typeof state.me === 'object' && names.me) out.me = { name: names.me, ...state.me };
  if (Array.isArray(state.threats)) {
    out.threats = state.threats.map((t, i) => {
      const nm = names.threats?.[i];
      const copy = nm ? { name: nm, ...t } : { ...t };
      if (noList && TAUGHT.has(nm)) delete copy.special_moves;
      return copy;
    });
  }
  return out;
}

const stripShort = (text) => (typeof text === 'string' ? text.replace(SHORT, '') : text);

export function studentQuestions(questions) {
  return Object.fromEntries(Object.entries(questions).map(([k, q]) => [k,
    q?.criteria ? { ...q, criteria: Object.fromEntries(Object.entries(q.criteria).map(([n, t]) => [n, stripShort(t)])) } : q]));
}

/** The student's copy when the seat is a local student (DREX_PROVIDER=local); STUDENT_NO_LIST=1 leaves the list out. */
export function forStudent(state, questions, arena, env = process.env) {
  if (env.DREX_PROVIDER !== 'local') return { state, questions };
  return { state: studentState(state, namesOf(arena), { noList: env.STUDENT_NO_LIST === '1' }), questions: studentQuestions(questions) };
}
