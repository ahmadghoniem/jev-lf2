// The student used to read a stripped copy of the ask: verdict and duplicate
// sentences were cut here by regex after the menu wrote them. Step 4 removed
// them where they are written (src/state/options.mjs), so there is nothing
// left to strip: the menu text is the student text.
// withoutSaid stays as an identity for training builders that normalize asks
// before comparing them.
export const withoutSaid = (text) => text;

export const VARIANT = 'calc';
export const NUMBERS = 'shown';

const FIGHT = new Set(['action']);

export const TAUGHT = new Set(['Henry', 'Woody', 'Davis', 'Louis', 'Firen', 'Freeze', 'Dennis', 'Deep', 'John', 'Rudolf']);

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

export function studentCopy({ state, questions, arena }) {
  const qs = {};
  for (const [id, q] of Object.entries(questions ?? {})) {
    qs[id] = { ...q };
  }
  return { state: studentState(state, arena), questions: qs };
}
