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

/**
 * Round 6 (2026-11-25): two students, from one harness. The teacher's text now says the MP you have beside each cost,
 * and the enemy's distance beside a shot's dead zone; Louis's "It only works below N HP." was always there.
 *   calc (default): the student's text as in round 5 (those three cut), and each fight option gets a `calc` record of
 *        exact differences (`calcFor`), which the model reads as numbers, not text (vela3_encoder.py calc head).
 *   said: the three sentences stay in the student's text, and no `calc`.
 * Chosen per process: STUDENT_VARIANT=calc|said (the model folder's vela3_config.json `decision.variant` says which
 * one a model was trained as; vela_server.py reports it).
 */
export const VARIANT = (globalThis.process?.env?.STUDENT_VARIANT || 'calc').trim();
if (!['calc', 'said'].includes(VARIANT)) throw new Error(`STUDENT_VARIANT must be calc or said, not ${VARIANT}`);

/**
 * Part 2 (the user, 2026-11-30: "testing both theories"; council lf2-s10): whether each option's damage and MP cost are
 * in the student's text, crossed with plain/calc. STUDENT_NUMBERS picks it per process:
 *   legacy (default): as r4-r7 were trained and r7Y plays: damage cut, the MP cost kept.
 *   learned: damage and the MP cost both cut, and the calc record's `mp` (MP you have less the cost, which gives the
 *            cost away) dropped; both are taught by Fact School only.
 *   shown:   damage and the MP cost both kept, as numbers the model reads.
 */
export const NUMBERS = (globalThis.process?.env?.STUDENT_NUMBERS || 'legacy').trim();
if (!['legacy', 'learned', 'shown'].includes(NUMBERS)) throw new Error(`STUDENT_NUMBERS must be legacy, learned or shown, not ${NUMBERS}`);
const DAMAGE = / ?Damage is \d+[^.]*\./g;
/**
 * The other ways an option says damage (lf2-s10 round 2, Seats A and C found 30 in the learned copy): out of the learned
 * copy too, keeping what is not damage (reach, timing, knock-downs).
 */
const DAMAGE_LEARNED = [
  // "Its damage drops with distance: 80 within about 220, ..., 5 to about 605, and nothing past that." -> its reach
  [/Its damage drops with distance: [^.]*?(\d+)(?:, and nothing past that)?\./g, (s) => {
    const last = [...s.matchAll(/about (\d+)/g)].at(-1)?.[1];
    return last ? `Its damage drops with distance, to nothing past about ${last}.` : 'Its damage drops with distance.';
  }],
  [/ ?At the enemy's distance now it hits for \d+\./g, ''],
  [/ \(damage \d+\)/g, ''],
  [/(each round is (?:\d+ more shots|one more shot)) of \d+ for \d+ MP/g, '$1'],
  [/: (\d+) shots of \d+ in all \(\d+\), over (\d+) ticks, for \d+ MP \(the first shot alone \d+\)/g, ': $1 shots in all, over $2 ticks'],
  [/Punch the enemy you hold, \d+ a punch([.,])/g, 'Punch the enemy you hold$1'],
  [/It takes \d+ on landing about/g, 'It lands about'],
  [/punch \(\d+ each, (about \d+ ticks apart)\) or throw it \(\d+ on landing\)/g, 'punch ($1) or throw it'],
  [/, and the drop costs each one \d+ HP/g, ''],
  [/(Swing your [^:.]+ from where you stand): \d+(?: \(\d+ on the run\))?/g, '$1'],
  [/\((\d+) hits for \d+\)/g, '($1 hits)'],
  [/\(a hit of \d+\)/g, '(a hit)'],
  [/is hit for \d+( and knocked down)?/g, 'is hit$1'],
  // "Your moves become: dash attack (85, knocks down, 40 MP), air push (a shot, 80 up close, knocks down, ...)"
  [/Your moves become: [^.]*\./g, (s) => s.replace(/([(,] ?)\d+(?: up close)?(?: \(\d+ on the run\))?(?=[,)])/g, '$1')
    .replace(/, \d+ MP(?=[,)])/g, '').replace(/, \d+ in all(?=[,)])/g, '').replace(/, no MP(?=[,)])/g, '')
    // a cost alone in its brackets, "disappear (350 MP)", "transform (no MP)" (lf2-s10 round 3, Seat A: 11 rows)
    .replace(/\((?:\d+|no) MP\)/g, '()')
    .replace(/\(\s*,\s*/g, '(').replace(/,\s*,/g, ',').replace(/,\s*\)/g, ')').replace(/ \(\)/g, '').replace(/\(\s*\)/g, '')],
];
/** The MP cost, every way the options say it; the HP cost and "still works when MP runs out" stay (not the price). */
const MP_COST = [
  [/ ?MP cost \d+(?:, taken as it plays)?\./g, ''],
  [/Costs no MP but (\d+) HP\./g, 'HP cost $1.'],
  [/ ?Costs no MP\./g, ''],
  [/Costs \d+ MP and (\d+) HP(, and still works when MP runs out)?\./g, (_, hp, short) => `HP cost ${hp}.${short ? ' It still works when MP runs out.' : ''}`],
  [/ ?Costs \d+ MP(, and still works when MP runs out)?\./g, (_, short) => (short ? ' It still works when MP runs out.' : '')],
];

/** The comparisons the "said" student reads as sentences, cut from the "calc" student's text. */
const SAID = [
  / ?It only works below \d+ HP\./g,
  / MP you have \d+\./g,
  /; the enemy is \d+ away(?=\)\.)/g,
];

/** A text without the "said" sentences: the flip builders compare both halves this way, so a pair's audit is the same
 * for both students (in the said copy the MP you have and the enemy's distance are option text, as state in the other). */
export const withoutSaid = (text) => (typeof text === 'string' ? SAID.reduce((t, r) => t.replace(r, ''), text) : text);

/** Always out of the student's copy (train_vela.py `ALWAYS`, with its reasons there). */
// Keep studentCopy lean and synced with the cleaned ask; compact ball-class tags stay on moves for both models.
const ALWAYS = [
  ...(NUMBERS === 'shown' ? [] : [DAMAGE]),
  ...(VARIANT === 'calc' ? SAID : []),
  / HP you have \d+(?:; the enemy has \d+)?\./g,
];

/** Learned, out as the student plays (train_vela.py `LEARNED`, out of half its training asks). */
const LEARNED = [
  [/ ?(?:Its hits add up to knock the enemy down|Knocks the enemy down in one hit), which stops its attack and buys time\./g, ''],
  [/ ?Its hits stagger a fresh enemy but do not add up to knock it down\./g, ''],
  // The fixed sentence about a fresh enemy (learned); the one about this hit now ("On the enemy as it is now") stays.
  [/ ?(?:Dizzies a fresh enemy in one hit; another quick hit knocks it down|Staggers a fresh enemy; a (?:second|third) quick hit dizzies it|Staggers, and adds little toward a dizzy or a knock-down|Only staggers a fresh enemy; it goes down after a second quick hit)\./g, ''],
  [/, reaching about \d+/g, ''],
  // What a melee move does, before "It hits N ticks": past Louis's "It still works when MP runs out." too, which it
  // missed, and never the jump attack's, which no student was trained on (lf2-s4 bug 8; train_vela.py the same).
  [/^((?:MP cost \d+\. (?:MP you have \d+\. )?)?(?:It still works when MP runs out\. )?(?:HP cost [^.]*\. )?)(?!Jump straight up)[^.]+\. (?=It hits \d+ ticks after the keys)/g, '$1'],
  [/, about \d+ ticks each\. The 5th punch ends the hold: the enemy falls beside you and stands up about 38 ticks later\./g, '.'],
  [/ Four punches and then a throw deal \d+ in all; five punches deal \d+\./g, ''],
];

/** The questions about the fight, whose texts get every cut; the rest lose only the MP-short sentence. */
const FIGHT = new Set(['action']);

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
  if (NUMBERS === 'learned') for (const [r, to] of [...MP_COST, ...DAMAGE_LEARNED]) t = t.replace(r, to);
  for (const [r, to] of LEARNED) t = t.replace(r, to);
  if (NUMBERS === 'learned') t = t.replace(/^ +/, '').replace(/ {2,}/g, ' ');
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

/** "165 of 500" or 165 -> 165; anything else -> null. */
const num = (v) => {
  const n = typeof v === 'number' ? v : Number(/^\s*(-?\d+(?:\.\d+)?)/.exec(String(v ?? ''))?.[1]);
  return Number.isFinite(n) ? n : null;
};

/** The calc record's keys, in the order the model reads them (vela3_encoder.py CALC_KEYS). */
export const CALC_KEYS = ['mp', 'hp', 'gap'];

/**
 * The exact differences behind three comparisons the round-5 student failed (council s1-lessons), per option of a fight
 * question, from the TEACHER's text and state (the numbers are there; the calc student's copy cuts some of them):
 *   mp:  the MP you have minus the option's MP cost (an option that "still works when MP runs out" has none);
 *   hp:  the option's "only works below N HP" minus your HP (above 0: it works);
 *   gap: the enemy's distance minus the option's "under about N away" dead zone (above 0: it does not overlap).
 * Missing = the comparison does not apply to that option. Neutral numbers, no advice: what they mean is learned.
 */
export function calcFor(state, criteria) {
  const mp = num(state?.me?.mp), hp = num(state?.me?.hp), dist = num(state?.threats?.[0]?.distance);
  const out = {};
  for (const [k, text] of Object.entries(criteria ?? {})) {
    if (typeof text !== 'string') continue;
    const rec = {};
    const cost = /MP cost (\d+)\./.exec(text);
    if (cost && mp != null && NUMBERS !== 'learned' && !/It still works when MP runs out/.test(text)) rec.mp = mp - Number(cost[1]);
    const below = /It only works below (\d+) HP\./.exec(text);
    if (below && hp != null) rec.hp = Number(below[1]) - hp;
    const dead = /under about (\d+) away/.exec(text);
    if (dead && dist != null) rec.gap = dist - Number(dead[1]);
    if (Object.keys(rec).length) out[k] = rec;
  }
  return out;
}

/** The student's copy of one ask: `{ state, questions }`, the teacher's as built by policies.mjs. With the teacher's
 * state given and the calc variant, each fight question also carries `calc` (`calcFor`, from the uncut text). */
export function studentCopy({ state, questions, arena }) {
  const qs = {};
  for (const [id, q] of Object.entries(questions ?? {})) {
    const cut = FIGHT.has(id) ? (v, k) => studentText(v, k) : stripShort;
    qs[id] = { ...q, ...(q.instructions != null && { instructions: FIGHT.has(id) ? studentText(q.instructions) : q.instructions }),
      ...(q.criteria && { criteria: Object.fromEntries(Object.entries(q.criteria).map(([k, v]) => [k, cut(v, k)])) }) };
    if (VARIANT === 'calc' && FIGHT.has(id) && state && q.criteria) qs[id].calc = calcFor(state, q.criteria);
  }
  return { state: studentState(state, arena), questions: qs };
}
