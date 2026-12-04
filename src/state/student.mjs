
const SHORT = / ?You are \d+ short, and a special does not start without its MP: picked now, [^.]*\./g;

export const VARIANT = 'calc';
export const NUMBERS = 'shown';

const SAID = [
  / ?It only works below \d+ HP\./g,
  / MP you have \d+\./g,
  /; the enemy is \d+ away(?=\)\.)/g,
];

export const withoutSaid = (text) => (typeof text === 'string' ? SAID.reduce((t, r) => t.replace(r, ''), text) : text);

const ALWAYS = [
  ...SAID,
  / HP you have \d+(?:; the enemy has \d+)?\./g,
];

const LEARNED = [
  [/ ?(?:Its hits add up to knock the enemy down|Knocks the enemy down in one hit), which stops its attack and buys time\./g, ''],
  [/ ?Its hits stagger a fresh enemy but do not add up to knock it down\./g, ''],
  [/ ?(?:Dizzies a fresh enemy in one hit; another quick hit knocks it down|Staggers a fresh enemy; a (?:second|third) quick hit dizzies it|Staggers, and adds little toward a dizzy or a knock-down|Only staggers a fresh enemy; it goes down after a second quick hit)\./g, ''],
];

const FIGHT = new Set(['action']);

export const TAUGHT = new Set(['Henry', 'Woody', 'Davis', 'Louis', 'Firen', 'Freeze', 'Dennis', 'Deep', 'John', 'Rudolf']);

const stripShort = (text) => (typeof text === 'string' ? text.replace(SHORT, '') : text);

export function studentText(text, name = null) {
  let t = stripShort(text);
  if (typeof t !== 'string') return t;
  for (const r of ALWAYS) t = t.replace(r, '');
  for (const [r, to] of LEARNED) t = t.replace(r, to);
  return t;
}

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
    const cut = FIGHT.has(id) ? (v, k) => studentText(v, k) : stripShort;
    qs[id] = { ...q, ...(q.instructions != null && { instructions: FIGHT.has(id) ? studentText(q.instructions) : q.instructions }),
      ...(q.criteria && { criteria: Object.fromEntries(Object.entries(q.criteria).map(([k, v]) => [k, cut(v, k)])) }) };
  }
  return { state: studentState(state, arena), questions: qs };
}
