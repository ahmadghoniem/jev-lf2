// Flip-pair builder for the five reverse-ball clash families from the council
// table (seat A lines 75-95), 12-11. One file, self-contained: the shared
// helpers are copied from build-flips-elements.mjs / build-flips-projectiles.mjs
// (no build-flips-common.mjs exists); labels come only from the engine rules in
// src/lf2data/interactions.mjs and the frame simulator in training/engine-targets.mjs,
// proven per side on both boards before a pair is pooled.
//
// Families:
//  ice_into_strong_ball            our Freeze ice blast (209) into an incoming
//                                  ball: a B6-convertible foe ball (ICE_TURNS in
//                                  interactions.mjs) turns to ice and flies back
//                                  while ours goes on (B6); the same foe's real
//                                  piercing/breaker ball destroys ours and goes
//                                  on (B1+B2). Firen's 210 is never a conversion
//                                  case: ice vs fire is both-stop (B7), and 210 is
//                                  not in ICE_TURNS.
//  incoming_piercing_vs_our_normal
//                                  A real piercing ball (Henry's 208 super arrow
//                                  or John's 214 disk) incoming against our
//                                  normal ball: ours stops, the piercing ball
//                                  goes on (B1+B2, rank piercing > normal).
//                                  A-side: the real foe's real normal ball, which
//                                  our normal ball wipes out (B1+B3). Same-split
//                                  donors only; per-object counts in the report.
//  our_piercing_vs_breaker         our piercing ball (John's 214 disk, Henry's 208
//                                  arrow) into an incoming breaker (204): ours
//                                  stops, theirs goes on. Same caster position,
//                                  game-derived launch phases on both boards.
//  reflect_strike_vs_strong_ball   our plain swing (melee basic attack) or a
//                                  reflecting melee special against an incoming
//                                  ball with the foe inside strike reach: a
//                                  normal ball is sent back (B3+B5), a strong
//                                  ball goes through the swing and then hits us
//                                  (M1+B2 plus a simulated track arrival after
//                                  the swing's contact tick). The foe is a real
//                                  fighter who owns both ball classes (John,
//                                  Dennis), so both sides show the same foe and
//                                  only the ball differs. Variants plain and
//                                  special share the proof; counts are separate.
//  ball_into_ice_column            our normal ball into the enemy's standing ice
//                                  column (212, arena.walls with breaks: true,
//                                  now listed in state.danger like the field)
//                                  stops with it (B1+S1); with the column off our
//                                  line the ball flies on. Proof: the actual
//                                  column object is tracked through contact on
//                                  both boards with the simulator's own contact
//                                  pipeline (combatMove flight samples,
//                                  contacts(), meet() on real frames), so the
//                                  labeled B1+S1 stop is computed, not asserted.
//
// Every pair is built on a real CRAZY moment (runs/<id>/judgements.jsonl arena
// rows, markThrown applied); donors are real balls from same-split moments,
// one use each, never val for train or vice versa; MP affordability keeps a
// full 25-MP margin (training/pair-margins.mjs) so no pair is decided by an MP
// line. Zero kept pairs in a family is a reported failure, never a silent drop.

import { drawnStop } from './stop-draw.mjs';
import { fileURLToPath as repoPath } from 'node:url';
const REPO = repoPath(new URL('../', import.meta.url)).split(String.fromCharCode(92)).join('/').replace(/[/]$/, '');
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { markThrown } from './history.mjs';
import { engineTargets, combatMove, contacts, objectThing, foeObjects } from './engine-targets.mjs';

const H = new URL('../src', import.meta.url).href;
const { offer, studentPolicy } = await import(`${H}/executor/policies.mjs`);
const { semanticState, doing, unhittable, enemyHitWindow, resetFrameMemory } = await import(`${H}/state/arena.mjs`);
const { setMenuFiltersOff, label } = await import(`${H}/state/options.mjs`);
const { studentCopy, TAUGHT, withoutSaid } = await import(`${H}/state/student.mjs`);
const { LINE_Z } = await import(`${H}/state/bot.mjs`);
const { isNormalBallMove, ballClassOf } = await import('./paid-cancel.mjs');
const { ballSpent, ticksToMeet } = await import(`${H}/state/enemykit.mjs`);
const { profileFor, framesFor, index } = await import(`${H}/lf2data/tables.mjs`);
const { contactReach } = await import(`${H}/lf2data/frames.mjs`);
const { MP_MARGIN } = await import('./pair-margins.mjs');
const { ICE_TURNS, meet } = await import(`${H}/lf2data/interactions.mjs`);

const RUNS_DIR = `${REPO}/runs`;
const TEST_CF_PATH = `${REPO}/training/test-moments.jsonl`;
const SPLIT_PATH = process.argv.includes('--split') ? process.argv[process.argv.indexOf('--split') + 1] : null;
if (!SPLIT_PATH) {
  console.error('usage: node training/build-flips-reverse-balls.mjs --split training/data-t5/split.json');
  process.exit(2);
}
const SPLIT = JSON.parse(readFileSync(SPLIT_PATH, 'utf8'));
const OUT_DIR = process.env.BUILD_DIR ?? `${REPO}/training/data-t5`;
const TRAIN_OUT = `${OUT_DIR}/flips-train-reverse-balls.jsonl`;
const DEV_OUT = `${OUT_DIR}/flips-dev-reverse-balls.jsonl`;
const REPORT_OUT = `${OUT_DIR}/report-flips-reverse-balls.json`;
const MAX_PER_RUN = 5;

const TARGETS = {
  ice_into_strong_ball:            { train: 80, dev: 24, heldOut: false },
  incoming_piercing_vs_our_normal: { train: 48, dev: 8, heldOut: false },
  our_piercing_vs_breaker:         { train: 56, dev: 12, heldOut: false },
  reflect_strike_vs_strong_ball:   { train: 70, dev: 20, heldOut: false },
  ball_into_ice_column:            { train: 20, dev: 8, heldOut: false },
};
// The reflecting-strike family pools two variants under one shared proof
// (plain basic swing, reflecting melee special); each variant is required in
// both splits, with its own count.
const VARIANT_WANT = {
  reflect_strike_vs_strong_ball: {
    plain: { train: 35, dev: 10 },
    special: { train: 35, dev: 10 },
  },
};
const FAMILIES = Object.keys(TARGETS);

let rngState = 41517;
const rnd = () => ((rngState = (rngState * 1103515245 + 12345) % 2147483648) / 2147483648);
const shuffle = (arr) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

const ID_BY_NAME = Object.fromEntries(
  index
    .filter((r) => r.type === 0)
    .map((r) => [r.file.replace(/.*\//, '').replace(/-r\.txt$|\.txt$/, '').toLowerCase(), r.id])
);
const idForName = (name) => ID_BY_NAME[String(name || '').toLowerCase()] ?? null;

// Injected enemy objects must be spawned by the enemy shown in that particular ask.
const OWNERS = new Map();
for (const row of index.filter((r) => r.type === 0)) {
  for (const f of Object.values(framesFor(row.id) ?? {})) {
    for (const o of [].concat(f?.opoint ?? [])) {
      if (o?.oid != null) (OWNERS.get(o.oid) ?? OWNERS.set(o.oid, new Set()).get(o.oid)).add(row.id);
    }
  }
}
const INJECTED = new WeakSet(), FOREIGN_ASKS = new WeakSet();

// Which taught fighter can fire which ball class, keyed on move data only
// (clash flags / spawned object states via paid-cancel.mjs ballClassOf), never
// on a character's name.
const SHOOTERS = { normal: new Set(), piercing: new Set(), breaker: new Set(), ice: new Set() };
for (const name of TAUGHT) {
  for (const m of profileFor(name)?.moves ?? []) {
    const c = ballClassOf(m);
    if (c && SHOOTERS[c]) SHOOTERS[c].add(name);
  }
}
const STRONG_SHOOTERS = new Set([...SHOOTERS.piercing, ...SHOOTERS.breaker]);
// Foes who own both a normal and a strong ball: family 4 stages the same real
// foe on both sides and only the ball differs.
const DUEL_FOES = new Set([...SHOOTERS.normal].filter((n) => STRONG_SHOOTERS.has(n)));
// Fighters whose kit holds a reflecting melee special, and the move rule that
// names one (copied from build-flips-elements.mjs: a special, melee, no
// weapon, damaging, not a shield).
const REFLECT_FIGHTERS = new Set(['Woody', 'Louis', 'Davis', 'Dennis', 'Deep', 'Rudolf']);
const isReflectingMeleeSpecial = (m) => (
  m && m.category === 'special' && m.kind === 'melee' && !m.needsWeapon && (m.damage ?? 0) > 0 && !m.shield
);

const HELPLESS_SET = new Set(['broken_guard', 'caught', 'frozen', 'drinking', 'throwing', 'casting']);
const VULNERABLE_SET = new Set([...HELPLESS_SET, 'recovering']);

function syncThreat(t) {
  const d = doing(t);
  return {
    ...t,
    doing: d,
    vulnerable: VULNERABLE_SET.has(d),
    helpless: HELPLESS_SET.has(d),
  };
}

function moveForOptionKey(profile, key) {
  if (!profile) return null;
  if (key === 'rush_attack' || key === 'shoot') return profile.basicAttack ?? null;
  if (key.startsWith('special_')) {
    return (profile.moves ?? []).find((m) => m.category === 'special' && `special_${label(m)}` === key) ?? null;
  }
  return (profile.moves ?? []).find((m) => m.category !== 'special' && !m.needsWeapon && label(m) === key) ?? null;
}

function buildStudentAsk(arena, character, { filtersOff = [] } = {}) {
  setMenuFiltersOff(filtersOff);
  try {
    const profile = profileFor(character);
    resetFrameMemory();
    const a = { ...drawnStop(arena), nearest: arena.threats?.[0]?.gap ?? Infinity };
    const rawOptions = offer(a, profile);
    const policy = studentPolicy({ model: 'flips-reverse-balls', audience: 'cloud', readyInMs: () => 0 }, profile);
    const questions = policy.questions(rawOptions, a);
    const teacherState = semanticState({ arena: a, profile });
    const copy = studentCopy({ state: teacherState, questions: { action: questions.action }, arena: a });
    const ask = {
      state: copy.state,
      instructions: copy.questions.action.instructions,
      options: copy.questions.action.criteria,
    };
    const enemyId = arena.threats?.[0]?.id;
    if ([...(arena.energy ?? []), ...(arena.flying ?? []), ...(arena.walls ?? [])]
      .some((o) => INJECTED.has(o) && !OWNERS.get(o.id)?.has(enemyId))) FOREIGN_ASKS.add(ask);
    return ask;
  } finally {
    setMenuFiltersOff([]);
  }
}

function diffObjectPaths(a, b, prefix = '') {
  const out = [];
  if (JSON.stringify(a) === JSON.stringify(b)) return out;
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) {
      const p = prefix ? `${prefix}.${k}` : k;
      out.push(...diffObjectPaths(a[k], b[k], p));
    }
    return out;
  }
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
    for (let i = 0; i < a.length; i++) out.push(...diffObjectPaths(a[i], b[i], `${prefix}[${i}]`));
    return out;
  }
  out.push(prefix);
  return out;
}

function computeAskDiff(A, B) {
  const paths = [];
  for (const p of diffObjectPaths(A.state, B.state, 'state')) paths.push(p);
  if (withoutSaid(A.instructions) !== withoutSaid(B.instructions)) paths.push('instructions');
  const keys = new Set([...Object.keys(A.options), ...Object.keys(B.options)]);
  for (const k of keys) {
    if (!(k in A.options) || !(k in B.options) || withoutSaid(A.options[k]) !== withoutSaid(B.options[k])) {
      paths.push(`options.${k}`);
    }
  }
  return paths.sort();
}

// Each family names the one engine-labeled fact its two asks differ by, and
// every other diff path that can legitimately follow from it (menu text that
// reads the same fact). Anything outside the spec drops the pair.
const AUDIT_SPEC = {
  ice_into_strong_ball: {
    requiredAny: [['state.danger[0].what'], ['state.danger']],
    allowed: (p, profile) => {
      const swing = profile?.basicAttack ? label(profile.basicAttack) : 'punch';
      const i = /^state\.danger\[(\d+)\]\.(what|arrives_in_ticks)$/.exec(p);
      return !!i
      || p === 'state.danger'
      || p === 'state.threats[0].name'
      || p === 'options.close_in'
      || p === 'options.jump_back'
      || p === `options.${swing}`;
    },
    rationale: `The labeled fact is state.danger[0].what ("a normal ball" vs "a piercing ball" / "a ball-breaker") for the real-ball variants, or the danger array itself for the no_incoming variant (good board: no incoming ball; bad board: a real transplanted strong ball). Other danger rows/etas only when a second inbound ball reorders or its eta shifts with the swapped ball's speed. Optional threats[0].name for the foe-swap variants; optional close_in/jump_back enemyReach clauses and the basic-swing eta the menu prints against each ball (legitimate punchBallText). Zero instruction or ice-blast option diffs.`,
  },
  incoming_piercing_vs_our_normal: {
    required: ['state.danger[0].what'],
    allowed: (p, profile) => {
      const swing = profile?.basicAttack ? label(profile.basicAttack) : 'punch';
      const i = /^state\.danger\[(\d+)\]\.(what|arrives_in_ticks)$/.exec(p);
      return p === 'state.threats[0].name'
      || !!i
      || /^state\.own_projectiles\[\d+\]\.arrives_in_ticks$/.test(p)
      || p === 'options.close_in'
      || p === 'options.jump_back'
      || p === `options.${swing}`;
    },
    rationale: `The foe-swap to the piercing ball's real owner (Henry for 208, John for 214) changes state.danger[0].what ("a normal ball" vs "a piercing ball") and, on a swap, threats[0].name; other danger rows / own_projectiles etas only when a second ball reorders or its eta shifts with the swapped ball's speed; optional close_in/jump_back enemyReach clauses and punchBallText eta. Zero instruction diffs.`,
  },
  our_piercing_vs_breaker: {
    required: ['state.threats[0].name', 'state.danger[0].what'],
    allowed: (p, profile) => ['state.threats[0].name', 'state.threats[0].armour'].includes(p)
      || /^state\.danger\[0\]\.(what|arrives_in_ticks|distance)$/.test(p)
      || ['options.close_in', 'options.jump_back', 'options.' + label(profile.basicAttack)].includes(p),
    rationale: 'Same caster distance. Each game launch determines its own offset, speed and arrival.',
  },
  reflect_strike_vs_strong_ball: {
    required: ['state.danger[0].what'],
    allowed: (p, profile, meta) => {
      const swing = profile?.basicAttack ? label(profile.basicAttack) : 'punch';
      const i = /^state\.danger\[(\d+)\]\.(what|arrives_in_ticks)$/.exec(p);
      return !!i
      || p === `options.${swing}`
      || (p.startsWith('options.') && (meta?.ruledOut ?? []).includes(p.slice('options.'.length)));
    },
    rationale: `Same real foe (John or Dennis, staged inside strike reach) on both sides; only the incoming ball differs, so state.danger[0].what ("a normal ball" vs a piercing/breaker word), optional arrives_in_ticks when speeds differ, and only the ruled-out strike option(s) whose text the menu prints against the ball (plain punchBallText on the plain variant). Zero instruction or other option diffs.`,
  },
  ball_into_ice_column: {
    required: [],
    allowed: (p, profile, meta) => {
      const i = /^state\.danger\[(\d+)\]\.(what|distance|side|line|line_gap|arrives_in_ticks)$/.exec(p);
      return p === 'state.danger'
      || !!i
      || p === 'options.close_in'
      || p === 'options.jump_back'
      || (p.startsWith('options.') && (meta?.ruledOut ?? []).includes(p.slice('options.'.length)));
    },
    rationale: `Standing breakable columns are listed in state.danger like the field: the B board shows the real column on our line, the A board the same column moved off it, so the column row's line/line_gap/distance/side (and its index, i.e. the whole array) differs while the ruled-out shot stays offered on both. The contact itself is tracked per board by the builder with the simulator's contact pipeline.`,
  },
};

const auditDrops = Object.fromEntries(FAMILIES.map((f) => [f, { dropped: 0, reasons: {} }]));
const funnels = { train: {}, dev: {} };
let currentSplit = null;
const recordDrop = (fam, reason) => {
  auditDrops[fam].dropped++;
  auditDrops[fam].reasons[reason] = (auditDrops[fam].reasons[reason] ?? 0) + 1;
  if (currentSplit) {
    const f = (funnels[currentSplit][fam] ??= { entered: 0, considered: 0, pooled: 0, drops: {} });
    f.drops[reason] = (f.drops[reason] ?? 0) + 1;
  }
};
const funnel = (split, fam, stage) => {
  const f = (funnels[split][fam] ??= { entered: 0, considered: 0, pooled: 0, drops: {} });
  f[stage] = (f[stage] ?? 0) + 1;
};

function auditPair(fam, A, B, ruledOut, profile, meta = {}) {
  meta.ruledOut = ruledOut;
  if (FOREIGN_ASKS.has(A) || FOREIGN_ASKS.has(B)) {
    recordDrop(fam, 'foe_does_not_own_object');
    return { ok: false };
  }
  const keysA = Object.keys(A.options);
  const keysB = Object.keys(B.options);
  if (keysA.length !== keysB.length || !keysA.every((k) => k in B.options)) {
    recordDrop(fam, 'option_key_mismatch');
    return { ok: false };
  }
  if (!ruledOut.length) {
    recordDrop(fam, 'empty_ruled_out');
    return { ok: false };
  }
  if (!ruledOut.every((k) => k in A.options && k in B.options)) {
    recordDrop(fam, 'ruled_out_missing_from_menu');
    return { ok: false };
  }
  if (ruledOut.length >= keysA.length) {
    recordDrop(fam, 'no_keep_options_left');
    return { ok: false };
  }
  if (A.state.threats?.some((t) => 'special_moves' in t) || B.state.threats?.some((t) => 'special_moves' in t)) {
    recordDrop(fam, 'special_moves_leaked');
    return { ok: false };
  }
  const diff = computeAskDiff(A, B);
  const spec = AUDIT_SPEC[fam];
  let missing = [];
  if (spec.required) {
    missing = spec.required.filter((p) => !diff.includes(p));
  } else if (spec.requiredAny) {
    const okAny = spec.requiredAny.some((req) => req.every((p) => diff.includes(p)));
    if (!okAny) missing = ['requiredAny'];
  }
  const extra = diff.filter((p) => !spec.allowed(p, profile, meta));
  if (missing.length || extra.length) {
    recordDrop(fam, `diff_audit(missing:${missing.join(',')}|extra:${extra.join(',')})`);
    return { ok: false };
  }
  return { ok: true, diff };
}

function readRunSet(path, extractor) {
  if (!existsSync(path)) return new Set();
  const s = new Set();
  for (const l of readFileSync(path, 'utf8').split('\n')) {
    if (!l) continue;
    try {
      const r = extractor(JSON.parse(l));
      if (r) s.add(r);
    } catch {}
  }
  return s;
}

const testRuns = readRunSet(TEST_CF_PATH, (r) => r.id?.split('/')[0]);
// With --split the sealed games are excluded by the split itself and dev is the
// val list; train is every other catalog run (split.json's train array is empty).
for (const run of Object.keys(SPLIT?.test ?? {})) testRuns.add(run);
const forbiddenEverywhere = new Set([...testRuns]);

// Sealed and test-moments games are dropped before any manifest/judgements file
// is opened (peekRun reads both): a sealed holdout game must never be peeked,
// even to learn its fighters.
const sealedEverywhere = new Set(SPLIT.sealed ?? []);
const allRunDirs = readdirSync(RUNS_DIR)
  .filter((d) => /^2026-/.test(d) && !forbiddenEverywhere.has(d) && !sealedEverywhere.has(d))
  .sort().reverse();

function peekRun(d) {
  const jf = `${RUNS_DIR}/${d}/judgements.jsonl`;
  const tf = `${RUNS_DIR}/${d}/ticks.jsonl`;
  const mf = `${RUNS_DIR}/${d}/manifest.json`;
  let hasArena = false;
  let hasJmp = false;
  let me = null;
  let foe = null;
  let assignedMe = null;
  let assignedFoe = null;
  let stageWidth = 1500;

  if (existsSync(mf)) {
    try {
      const m = JSON.parse(readFileSync(mf, 'utf8'));
      assignedMe = m.character ?? null;
      assignedFoe = m.vs ?? null;
      if (m.character) me = m.character;
      if (m.loop?.stageWidth) stageWidth = m.loop.stageWidth;
    } catch {}
  }

  if (existsSync(jf)) {
    let text;
    try { text = readFileSync(jf, 'utf8').slice(0, 65536); } catch { text = ''; }
    for (const l of text.split('\n')) {
      if (!l) continue;
      let j; try { j = JSON.parse(l); } catch { continue; }
      if (j.arena?.me && j.arena.threats?.length === 1) {
        hasArena = true;
        me = j.arena.me.name;
        foe = j.arena.threats[0].name;
        break;
      }
      if (typeof j.state?.threats?.[0]?.mp === 'string' && /^\d+ of /.test(j.state.threats[0].mp)) {
        hasJmp = true;
        break;
      }
    }
  }

  if (!hasArena) {
    if (!existsSync(tf)) return null;
    if (d < '2026-10-18T14-55-34' && !hasJmp) return null;
    let text;
    try { text = readFileSync(tf, 'utf8').slice(0, 65536); } catch { return null; }
    for (const l of text.split('\n')) {
      if (!l) continue;
      let t; try { t = JSON.parse(l); } catch { continue; }
      if (Array.isArray(t.threats) && t.threats.length === 1 && t.threats[0].name) {
        foe = t.threats[0].name;
        me = me || t.me?.name;
        break;
      }
    }
  }

  if (!TAUGHT.has(me) || !TAUGHT.has(foe)) return null;
  const isMirrorRun = assignedMe && assignedFoe
    ? assignedMe.toLowerCase() === assignedFoe.toLowerCase()
    : me.toLowerCase() === foe.toLowerCase();
  const source = hasArena ? 'arena' : (d >= '2026-10-18T14-55-34' ? 'ticks_full' : 'ticks_jmp');
  return {
    run: d,
    me,
    foe,
    assignedMe,
    assignedFoe,
    isMirrorRun,
    source,
    stageWidth,
    untouched: true,
  };
}

const catalog = [];
for (const d of allRunDirs) {
  const info = peekRun(d);
  if (info) catalog.push(info);
}

const devRuns = new Set();
const trainRuns = new Set();
{
  const val = new Set(SPLIT.val);
  const sealed = new Set(SPLIT.sealed ?? []);
  for (const r of catalog) {
    if (sealed.has(r.run)) continue;
    (val.has(r.run) ? devRuns : trainRuns).add(r.run);
  }
}

// All five families need real objects (inbound balls) or real walls (standing
// columns), which only arena rows carry, so ticks-only runs are skipped.
function loadArenas(info) {
  const { run } = info;
  const out = [];
  const jf = `${RUNS_DIR}/${run}/judgements.jsonl`;
  let text; try { text = readFileSync(jf, 'utf8'); } catch { return out; }
  for (const l of text.split('\n')) {
    if (!l) continue;
    let j; try { j = JSON.parse(l); } catch { continue; }
    const a = markThrown(run, j.arena, j.tick);
    const t0 = a?.threats?.[0];
    if (!a?.me || !t0 || !a.me.name || !t0.name) continue;
    if (!TAUGHT.has(a.me.name) || !TAUGHT.has(t0.name)) continue;
    if ((a.threats?.length ?? 0) !== 1) continue;
    if ((a.me.hp ?? 0) <= 0 || (t0.hp ?? 0) <= 0) continue;
    out.push({ tick: j.tick, arena: a, source: 'arena' });
  }
  return out;
}

// ---------- donors ----------
// Real balls mined from same-split arena rows, one use each, never val for
// train. Bucketed by owning foe and ball class, reserved after proof.
const DONORS = {
  normalByFoe: new Map(),   // foe name -> real inbound normal-class balls (incl. ICE_TURNS)
  strongByFoe: new Map(),   // foe name -> real inbound piercing + breaker balls
  arrowByFoe: new Map(),    // foe name -> real inbound 208 super arrows
};
const DONOR_CAPS = { normalByFoe: 200, strongByFoe: 200, arrowByFoe: 150 };
const DONOR_USED = new Set();
let donorMined = 0;

const ballStateOf = (o) => framesFor(o.id)?.[o.frame]?.state ?? null;
const ballClsOf = (o) => {
  const st = ballStateOf(o);
  if (st === 3005) return 'breaker';
  if (st === 3006) return 'piercing';
  if (st === 3000) return 'normal';
  return null;
};
// A real ball we did not construct, hostile, owned by the foe shown in the
// moment, flying in and not spent (landed builders' predicate). The on-line
// geometry gates (height, lane, distance) are applied where a base ball is
// picked; donors are repositioned onto the base geometry.
const isRealInboundBall = (o, t0) => !!o && o.hostile !== false && (o.closing || o.inFlight)
  && !o.passed && !o.carried && !ballSpent(o) && o.group === t0.team && OWNERS.get(o.id)?.has(t0.id);
const onLineNear = (o, minGap) => (o.zGap ?? 99) <= 20 && o.infront && (o.gap ?? 0) >= minGap;
const onLine = (o) => onLineNear(o, 100);
// The ball's real approach speed comes from its frame dvx (the speed field is
// ignored for energy-ball eta), so donor placement uses the frame, not the field.
const ballFrameSpeed = (o) => {
  const f = framesFor(o.id)?.[o.frame];
  const v = Math.abs(f?.dvx ?? 0);
  return v > 0 ? v : Math.abs(o.speed ?? 0);
};

// A donor's real approach speed: its frame dvx (the field the simulator's
// flight actually uses), falling back to the logged speed.
const donorSpeed = (donor) => ballFrameSpeed({ id: donor.ball.id, frame: donor.ball.frame, speed: donor.ball.speed });

// A candidate shot provably flies clear of every real object on the board:
// its own combatMove flight samples are tested with contacts() against every
// foe object's own track, tick by tick, and none touch. An empty verdict from
// engineTargets is not by itself proof of clear flight (a spend or an
// unsimulatable cast also returns nothing); this walks the flight instead.
function clearFlight(arena, profile, option) {
  const parts = combatMove(option, arena, profile);
  if (!parts?.length) return false;
  const tracks = foeObjects(arena);
  let live = false;
  for (const part of parts) {
    for (const smp of part.samples ?? []) {
      const ours = part.thing(smp);
      if (!ours || ours.kind !== 'ball') continue;
      live = true;
      for (const track of tracks) {
        for (const theirs of track.byTick.get(smp.tick) ?? []) {
          if (contacts(smp, theirs).length || contacts(theirs, smp).length) return false;
        }
      }
    }
  }
  return live;
}

// Keep the donor's live frame, frame age, remaining HP and speed.
// The base supplies the physical slot, placement, team and inbound direction.
const donorBall = (baseBall, donor, y) => ({
  ...baseBall, id: donor.ball.id, name: donor.ball.name, frame: donor.ball.frame,
  speed: donorSpeed(donor), pace: donorSpeed(donor), y, dy: y, yGap: Math.abs(y),
  hp: donor.ball.hp, waiting: donor.ball.waiting, vx: (baseBall.facing === "left" ? -1 : 1) * donorSpeed(donor),
});

// Replace the base ball in a list by matching slot AND id AND group: the JSON
// round-trip gives energy and flying separate objects with the same slot, so an
// identity swap leaves the original behind, but a bare slot match could clobber
// an unrelated object. Owner and type come from the real base object; only the
// identity/speed/height change.
const swapBallBySlot = (list, baseBall, bB) => (list ?? []).map((o) => (
  o.slot === baseBall.slot && o.id === baseBall.id && o.group === baseBall.group ? { ...o, ...bB } : o));

// The transplanted donor must be the real ball: its frame exists and is a live
// ball state, its class matches the recorded one, its speed is the frame's own
// dvx, its owner is the foe shown (or the swapped foe), and its coordinates sit
// on the base ball's lane (same z, x on the base's side). Returns null when
// honest, else a drop reason.
function donorSwapAudit({ arenaSwap, baseBall, donor, t0, dy, swapFoe }) {
  const fr = framesFor(donor.ball.id)?.[donor.ball.frame];
  if (!fr) return 'donor_frame_missing';
  const cls = (ballClsOf({ id: donor.ball.id, frame: donor.ball.frame }) ?? null);
  if (!cls) return 'donor_not_live_ball';
  const speed = donorSpeed(donor);
  if (!(speed > 0)) return 'donor_no_speed';
  const balls = [...(arenaSwap.energy ?? []), ...(arenaSwap.flying ?? [])]
    .filter((o) => o.group === (t0.team ?? null));
  // Ownership: exactly the foe's team owns the transplanted object and its id
  // is one the foe really spawns.
  const ownerId = idForName(swapFoe ?? t0.name);
  if (ownerId != null && !OWNERS.get(donor.ball.id)?.has(ownerId)) return 'donor_not_owned_by_foe';
  const b = balls.find((o) => o.slot === baseBall.slot && o.id === donor.ball.id);
  if (!b) return 'swap_ball_missing';
  if (Math.abs((b.z ?? 0) - (baseBall.z ?? 0)) > 0.5) return 'swap_z_moved';
  if (Math.abs((b.y ?? 0) - ((baseBall.y ?? 0) + dy)) > 0.5) return 'swap_y_wrong';
  if (Math.sign(b.x - arenaSwap.me.x) !== Math.sign(baseBall.x - arenaSwap.me.x)) return 'swap_side_moved';
  // Orientation must be the travel direction (toward us).
  const want = b.x >= arenaSwap.me.x ? 'left' : 'right';
  if (b.facing != null && b.facing !== want) return 'swap_facing_wrong';
  return null;
}

// A verdict that landed on the first tick from two objects with different clash
// groups is ambiguous: the labelled contact cannot be credited to one object.
const ambiguousAny = (target, keys) => keys.some((k) => target[k]?.ambiguous);

// Our shot flies down the lane, so the transplanted donor must be the only
// enemy ball left on that lane (infront, |zGap| <= 20, still flying and not
// passed). Any second on-lane ball could be the first thing our shot meets,
// making the labelled contact ambiguous, so this rejects the moment.
function loneBallOnLane(arenaSwap, donorId) {
  const meTeam = arenaSwap.me.team;
  const onLane = [...(arenaSwap.energy ?? []), ...(arenaSwap.flying ?? [])]
    .filter((o) => o.group != null && o.group !== meTeam && o.inFlight && !o.passed
      && o.infront && Math.abs(o.zGap ?? 99) <= 20);
  // The arena serializes one physical slot in both lists.
  return onLane[0]?.slot != null && onLane.every((o) => o.slot === onLane[0].slot
    && o.id === donorId && o.group === onLane[0].group && o.frame === onLane[0].frame);
}

// Donor buckets are keyed per split (`train:Foo`, `dev:Foo`) with a cap each:
// a flat cap would let the train mining pass fill every bucket and starve dev.
const dkey = (split, foeName) => `${split}:${foeName}`;
function addDonor(bucket, split, foeName, rec) {
  const k = dkey(split, foeName);
  let list = DONORS[bucket].get(k);
  if (!list) { list = []; DONORS[bucket].set(k, list); }
  if (list.length >= DONOR_CAPS[bucket]) return;
  list.push(rec);
}

function mineDonors() {
  for (const split of ['train', 'dev']) {
    const runs = split === 'dev' ? devRuns : trainRuns;
    for (const run of runs) {
      const info = catalog.find((c) => c.run === run);
      if (!info || info.source !== 'arena' || info.isMirrorRun) continue;
      for (const { tick, arena: a } of loadArenas(info)) {
        const t0 = a.threats[0];
        const meName = a.me.name;
        const seen = new Set();
        for (const o of [...(a.energy ?? []), ...(a.flying ?? [])]) {
          if (seen.has(o.slot)) continue;
          seen.add(o.slot);
          if (o.group === a.me.team) continue;
          if (!isRealInboundBall(o, t0)) continue;
          const cls = ballClsOf(o);
          if (!cls) continue;
          const rec = {
            run, tick, meName, foeName: t0.name, foeId: t0.id,
            ball: { id: o.id, name: o.name ?? `obj${o.id}`, frame: o.frame, speed: o.speed ?? 0, y: o.y ?? 0, hp: o.hp, waiting: o.waiting ?? 0 },
            split, fresh: true,
          };
          donorMined++;
          if (cls === 'normal') addDonor('normalByFoe', split, t0.name, rec);
          if (cls === 'piercing' || cls === 'breaker') addDonor('strongByFoe', split, t0.name, rec);
          if (o.id === 208) addDonor('arrowByFoe', split, t0.name, rec);
        }
      }
    }
  }
}

// Standing ice column (id 212, name 'column'). Its body is solid only in the
// standing frames (itr kind 14, e.g. f4/5, f54/55, f64/65); the formation
// frames (f0-3, f50-53, f60-63) carry the damaging arm instead. The column is
// logged as an energy object (3) in arena.energy and, when solid, also as a
// wall (breaks: true) - one real entity in two representations under one slot.
const COLUMN_ID = 212;
const columnFrameOf = (o) => framesFor(COLUMN_ID)?.[o?.frame] ?? null;
const columnSolidFrame = (frame) => /^column/.test(frame?.name ?? '') && (frame.itr ?? []).some((it) => it.kind === 14);

// One view per real standing column, joined by slot: the wall representation
// and the real logged energy object share a slot, so the map keeps them paired
// and gives the column its true logged frame (its chain and lifetime), never a
// generic frame or the zero-body 'mother' (id 212 f100-103).
function columnViews(arena) {
  const bySlot = new Map();
  for (const w of arena.walls ?? []) {
    if (!w.breaks || w.field || w.slot == null) continue;
    bySlot.set(w.slot, { wall: w, object: null });
  }
  for (const o of [...(arena.energy ?? []), ...(arena.flying ?? [])]) {
    if (o.id !== COLUMN_ID || o.slot == null) continue;
    const v = bySlot.get(o.slot);
    if (v && !v.object && columnFrameOf(o)) v.object = o;
  }
  return [...bySlot.values()].filter((v) => v.wall && v.object);
}

// Move every representation of the logged columns off our line together - the
// wall entries, arena.energy, arena.flying and arena.ownEnergy - so the ask
// (which reads walls) and the contact tracker (which reads the energy objects)
// always describe the same column. A half-moved board is never a valid pair.
function columnsOffLine(arena, offZ) {
  const colSlots = new Set([...(arena.energy ?? []), ...(arena.flying ?? []), ...(arena.ownEnergy ?? [])]
    .filter((o) => o.id === COLUMN_ID).map((o) => o.slot));
  if (!colSlots.size) return arena;
  const shift = (o) => (colSlots.has(o.slot) && (o.id === COLUMN_ID || /^freeze_column$/.test(o.name ?? '')))
    ? { ...o, z: o.z + offZ, dz: (o.dz ?? 0) + offZ, zGap: (o.zGap ?? 0) + offZ } : o;
  return {
    ...arena,
    walls: (arena.walls ?? []).map((w) => (colSlots.has(w.slot)
      ? { ...w, z: w.z + offZ, dz: (w.dz ?? 0) + offZ, zGap: (w.zGap ?? 0) + offZ } : w)),
    energy: (arena.energy ?? []).map(shift),
    flying: (arena.flying ?? []).map(shift),
    ownEnergy: (arena.ownEnergy ?? []).map(shift),
  };
}

// Track our shot's flight samples from combatMove through the simulator's own
// object pipeline (foeObjects -> flight, objectThing, contacts on real frames,
// meet) on one board. Returns the first contact with any tracked object at
// ({tick, slot, id, kind, frame, arrive, meet}) or null when the shot meets
// nothing and flies on. The first object hit is what decides the shot, so a
// competing ball or another column is not silently ignored.
function columnFirstContact(arena, profile, option) {
  const parts = combatMove(option, arena, profile);
  if (!parts?.length) return null;
  const tracks = foeObjects(arena);
  if (!tracks.length) return null;
  let best = null;
  for (const part of parts) {
    for (const smp of part.samples ?? []) {
      const oursThing = part.thing(smp);
      if (!oursThing || oursThing.kind !== 'ball') continue;
      for (const track of tracks) {
        for (const theirs of track.byTick.get(smp.tick) ?? []) {
          const theirsThing = objectThing(theirs);
          if (!theirsThing) continue;
          if (!contacts(smp, theirs).length && !contacts(theirs, smp).length) continue;
          const m = meet(oursThing, theirsThing);
          const hit = {
            tick: smp.tick, slot: track.object.slot, id: track.object.id,
            kind: theirsThing.kind, frame: theirs.frame?.id,
            arrive: track.arrival?.tick ?? null,
            meet: { ours: m.ours, theirs: m.theirs, rules: m.rules },
          };
          if (!best || smp.tick < best.tick) best = hit;
        }
      }
    }
  }
  return best;
}

// ---------- pools ----------
const pools = Object.fromEntries(FAMILIES.map((f) => [f, { train: [], dev: [] }]));
const runFamCount = new Map();
const canCollect = (split, fam, run, tick, gapTicks) => {
  if (pools[fam][split].length >= TARGETS[fam][split]) return false;
  const perRun = runFamCount.get(`${split}:${fam}:${run}`);
  if (perRun !== undefined && tick - perRun < gapTicks) return false;
  return true;
};
const recordCollected = (split, fam, run, tick, row) => {
  pools[fam][split].push(row);
  runFamCount.set(`${split}:${fam}:${run}`, tick);
  funnel(split, fam, 'pooled');
  auditDrops[fam].collected = (auditDrops[fam].collected ?? 0) + 1;
};

// ---------- scan order ----------
// Most-specific supply first so thin families get first claim on rare moments:
// real columns (family 6), punch reach (family 4), real convertible inbound
// (family 1), real arrow inbound (family 2), real strong inbound (family 3).
const srcOrder = (r) => (r.source === 'arena' ? 0 : 1);
const orderedCatalog = [...catalog].sort(srcOrder);

function splitPoolsFull(split) {
  return FAMILIES.every((f) => pools[f][split].length >= TARGETS[f][split]);
}

function needRunFor(split, info) {
  if (splitPoolsFull(split)) return false;
  if (split === 'train') return info.source === 'arena' && !poolsFullTrain();
  // dev: scan every arena run once; the pools cap the work.
  return info.source === 'arena';
}
const poolsFullTrain = () => splitPoolsFull('train');

// ---------- main scan ----------
mineDonors();
const blockerProbe = { attempted: 0, examples: [] };
const sub = (opts, ks) => Object.fromEntries(ks.map((k) => [k, opts[k]]));
let currentMe = null;
const varCounters = { f4: 0 };

for (const info of orderedCatalog) {
  if (splitPoolsFull('train') && splitPoolsFull('dev')) break;
  // A run in neither set (sealed, test-moments, or unknown to the split) is
  // skipped, never defaulted to train (council lf2-worker-review: the old
  // `? 'dev' : 'train'` leaked sealed holdout runs into train).
  const split = devRuns.has(info.run) ? 'dev' : trainRuns.has(info.run) ? 'train' : null;
  if (!split) continue;
  if (info.isMirrorRun) continue;
  if (split === 'train' ? !needRunFor('train', info) : !needRunFor('dev', info)) continue;
  currentSplit = split;
  const arenas = loadArenas(info);
  for (const { tick, arena: a, source } of arenas) {
    if (splitPoolsFull(split)) break;
    const t0 = a.threats[0];
    const profile = profileFor(a.me.name);
    if (!profile) continue;
    currentMe = a.me.name;
    const myDoing = doing(a.me);
    const myStand = myDoing === 'neutral' || myDoing === 'walking';
    const tDoing = doing(t0);
    const names = `${a.me.name} vs ${t0.name}`;
    const id = `${info.run}/${tick}`;
    const prioBase = null;
    const sign = Math.sign(t0.x - a.me.x) || 1;
    // Families 1-4 need a lane with no field walls or breakables; family 6
    // reads the breakables itself.
    const cleanLane = (a.walls ?? []).every((w) => !w.field && !w.breaks);

    // ---- family 6: ball_into_ice_column ----
    // A real standing ice column (id 212) as the enemy team has it: solid
    // frames carry itr kind 14 (f4/5, f54/55, f64/65), and it is logged both
    // as a wall (breaks: true) and as a real energy object under the same slot.
    // B: the real column on our line - our normal ball's first simulated
    // contact is that column and is a B1+S1 stop. A: every representation of
    // the same columns moved off our line together - the shot meets nothing and
    // flies on. The column is visible in state.danger on both boards, and only
    // the on-line/off-line fact differs. The first contact is checked, so a
    // competing ball or a nearer column is never ignored.
    if (source === 'arena' && SHOOTERS.normal.has(a.me.name) && myStand && !a.held
        && !unhittable(t0) && (a.ownEnergy ?? []).length === 0
        && canCollect(split, 'ball_into_ice_column', info.run, tick, 25)) {
      funnel(split, 'ball_into_ice_column', 'entered');
      // On our line the way the student sees it (|dz| within LINE_Z, the
      // same lane test behind the danger row's 'on your line'), and nearer than
      // the foe. Only solid columns count: a still-forming or 'mother' frame
      // has no solid body and cannot stop a ball.
      const views = columnViews(a)
        .filter((v) => columnSolidFrame(columnFrameOf(v.object)) && v.wall.infront
          && (v.wall.gap ?? 0) < (t0.gap ?? 0) && Math.abs(v.wall.dz ?? 99) <= LINE_Z)
        .sort((p, q) => (p.wall.gap ?? 0) - (q.wall.gap ?? 0));
      const target = views[0];
      if (!target) {
        recordDrop('ball_into_ice_column', 'no_column_on_line');
      } else {
        const w = target.wall;
        const offZ = (w.zHalf ?? 20) + 50;
        const meFace = { ...a.me, facing: sign >= 0 ? 'right' : 'left' };
        const tFace = syncThreat({ ...t0, frame: 0, waiting: 0, infront: true });
        const arenaB = { ...a, me: meFace, threats: [tFace], answerTicks: 2 };
        const arenaA = columnsOffLine(arenaB, offZ);
        blockerProbe.attempted++;
        // Candidate shot keys straight from the kit (the simulator only reads
        // the key): our normal-ball moves, affordable with margin. The menu
        // offer is checked after the sim proves contact. No range prefilter:
        // the simulator decides contact (12-12).
        const keyMoves = new Map();
        for (const k of [label(profile.basicAttack), 'shoot',
          ...(profile.moves ?? []).flatMap((m) => (m.category === 'special' ? [`special_${label(m)}`] : [label(m)]))]) {
          const m = moveForOptionKey(profile, k);
          if (m && ballClassOf(m) === 'normal' && !m.form
            && ((m.mp ?? 0) + MP_MARGIN <= a.me.mp || !!m.allowedWhenShort)
            && !keyMoves.has(k)) keyMoves.set(k, m);
        }
        if (!keyMoves.size) {
          recordDrop('ball_into_ice_column', 'no_candidate_options');
        } else {
          let pooled6 = false;
          for (const k of keyMoves.keys()) {
            if (pooled6) break;
            // B: the first simulated contact must be the real on-line column
            // and a B1+S1 stop. A: with every representation of the columns
            // moved off line together, the shot must meet nothing at all.
            const hitB = columnFirstContact(arenaB, profile, k);
            const bOk = hitB && hitB.kind === 'column' && hitB.slot === w.slot
              && hitB.meet.ours === 'stops' && hitB.meet.theirs === 'stops'
              && hitB.meet.rules.includes('B1') && hitB.meet.rules.includes('S1');
            if (!bOk) {
              recordDrop('ball_into_ice_column', !hitB ? 'b_no_column_contact'
                : hitB.kind !== 'column' ? 'b_first_not_column'
                : hitB.slot !== w.slot ? 'b_first_other_column' : 'b_not_column_stop');
              continue;
            }
            if (columnFirstContact(arenaA, profile, k) !== null) {
              recordDrop('ball_into_ice_column', 'a_column_contact');
              continue;
            }
            const A = buildStudentAsk(arenaA, a.me.name);
            const B = buildStudentAsk(arenaB, a.me.name);
            if (!(k in A.options) || !(k in B.options)) {
              recordDrop('ball_into_ice_column', 'shot_not_offered');
              continue;
            }
            const colRowB = (B.state.danger ?? []).find((d) => String(d.what ?? '').toLowerCase().includes('column')
              && d.side === 'front' && d.line === 'on your line');
            if (!colRowB) {
              recordDrop('ball_into_ice_column', 'b_column_not_visible');
              blockerProbe.examples.push({ run: info.run, tick, note: 'column missing from student danger list' });
              continue;
            }
            const check = auditPair('ball_into_ice_column', A, B, [k], profile);
            if (check.ok) {
              pooled6 = true;
              recordCollected(split, 'ball_into_ice_column', info.run, tick, {
                family: 'ball_into_ice_column', id, run: info.run, names,
                verification: 'frame_simulator',
                evidence: {
                  A: {
                    run: info.run, tick, foe: t0.name,
                    column: { slot: w.slot, frame: target.object.frame, gap: Math.round(w.gap ?? 0), off_line_by: offZ },
                    contact: columnFirstContact(arenaA, profile, k),
                  },
                  B: {
                    run: info.run, tick, foe: t0.name,
                    column: { slot: w.slot, frame: target.object.frame, gap: Math.round(w.gap ?? 0), danger: colRowB },
                    contact: { option: k, ...hitB },
                  },
                },
                ruled_out: [k], bad_side: 'B',
                why: `A real standing ice column (id 212, logged frame ${target.object.frame}) sits on our line at ${Math.round(w.gap ?? 0)} (B, visible as "${colRowB.what}", ${colRowB.line}); the shot's first simulated contact is that column at tick ${hitB.tick} and both stop (B1+S1). With every representation of the same column moved ${offZ}px off our line together, the shot meets nothing and flies on (A). Tracking the real column object through the simulator's own flight/contact pipeline proves each side.`,
                A, B, diff: check.diff,
              }, prioBase, { source });
            }
          }
          if (!pooled6) recordDrop('ball_into_ice_column', 'no_candidate_proved');
        }
      }
    }

    // ---- family 4: reflect_strike_vs_strong_ball (variants plain, special) ----
    // Real foe who owns both ball classes (John, Dennis). A: his real normal
    // ball, which the strike sends back (B3+B5); B: his real strong ball, which
    // goes through the swing (M1 pass-through, no_meeting) and then hits us -
    // the ball's own simulated track must still arrive at our body after the
    // swing's contact tick. me is never an ice shooter: Freeze's fist turns
    // normal balls to ice instead of sending them back, a different family.
    // Variant plain uses the melee basic attack; variant special uses a
    // reflecting melee special from the fighter's own kit. Both share this
    // proof; pooled and selected counts are kept per variant.
    if (source === 'arena' && DUEL_FOES.has(t0.name) && !SHOOTERS.ice.has(a.me.name) && myStand && !a.held
        && t0.onScreen !== false && Math.abs(t0.zGap ?? 99) <= 40 && (t0.gap ?? 999) <= 300
        && !unhittable(t0) && enemyHitWindow(t0).hittableIn === 0
        && canCollect(split, 'reflect_strike_vs_strong_ball', info.run, tick, 20)) {
      funnel(split, 'reflect_strike_vs_strong_ball', 'entered');
      const fam4 = 'reflect_strike_vs_strong_ball';
      const pooledV = (v) => pools[fam4][split].filter((r) => r.variant === v).length;
      const needV = (v) => pooledV(v) < VARIANT_WANT[fam4][v][split];
      if (!needV('plain') && !needV('special')) {
        recordDrop(fam4, 'variant_targets_met');
      } else {
        // Enumerate strike options from a preliminary ask with the foe staged
        // close (inside every reach): the plain melee basic plus affordable
        // reflecting melee specials from our own kit.
        const foeFacing = sign >= 0 ? 'left' : 'right';
        const meFacing = sign >= 0 ? 'right' : 'left';
        const tNear0 = syncThreat({
          ...t0, x: a.me.x + sign * 40, dx: sign * 40, gap: 40,
          range: 40, z: a.me.z, dz: 0, zGap: 0,
          infront: true, aligned: true, facing: foeFacing, frame: 0, waiting: 0, blink: 0,
        });
        const meFace0 = { ...a.me, facing: meFacing };
        const ask0 = buildStudentAsk({ ...a, me: meFace0, threats: [tNear0], answerTicks: 2 }, a.me.name);
        const strikeCands = [];
        const basicKey = label(profile.basicAttack);
        if (profile.basicAttack?.kind === 'melee' && contactReach(profile.basicAttack) > 0
            && (basicKey in ask0.options) && needV('plain')) {
          strikeCands.push({
            variant: 'plain', key: basicKey, move: profile.basicAttack,
            reach: contactReach(profile.basicAttack), pHit: profile.basicAttack?.hitTicks ?? 3,
          });
        }
        if (needV('special') && REFLECT_FIGHTERS.has(a.me.name)) {
          for (const m of profile.moves ?? []) {
            if (!isReflectingMeleeSpecial(m)) continue;
            const k = `special_${label(m)}`;
            if (!(k in ask0.options)) continue;
            if (!((m.mp ?? 0) + MP_MARGIN <= a.me.mp || !!m.allowedWhenShort)) continue;
            if (!(contactReach(m) > 0)) continue;
            if (!combatMove(k, { ...a, me: meFace0, threats: [tNear0], answerTicks: 2 }, profile)) {
              recordDrop(fam4, 'special_never_simulates');
              continue;
            }
            strikeCands.push({
              variant: 'special', key: k, move: m,
              reach: contactReach(m), pHit: m.hitTicks ?? 3,
            });
            if (strikeCands.filter((c) => c.variant === 'special').length >= 3) break;
          }
        }
        if (!strikeCands.length) {
          recordDrop(fam4, 'no_strike_candidates');
        } else {
          const ballSpeed = (d) => ballFrameSpeed({ id: d.ball.id, frame: d.ball.frame, speed: d.ball.speed });
          const dkeyOf = (d) => `${d.run}/${d.tick}/${d.ball.id}`;
          const usable = (d) => d.split === split && !DONOR_USED.has(dkeyOf(d)) && ballSpeed(d) >= 8;
          // Rotate source moments, then try distinct phases instead of four
          // copies of one frame. Earlier runs also avoid concentrating claims
          // on the newest real incoming boards used by other families.
          const order = (list, count, speed) => {
            const phases = new Map();
            const candidates = [...list].reverse();
            if (speed) candidates.sort((a, b) => Math.abs(ballSpeed(a) - speed) - Math.abs(ballSpeed(b) - speed));
            for (const d of candidates) {
              if (!usable(d) || (d.run === info.run && d.tick === tick)) continue;
              const phase = [d.ball.id, d.ball.frame, ballSpeed(d)].join('/');
              if (!phases.has(phase)) phases.set(phase, d);
              if (phases.size >= count) break;
            }
            return [...phases.values()];
          };
          const nCands = order(DONORS.normalByFoe.get(dkey(split, t0.name)) ?? [], 1);
          const sCands = order(DONORS.strongByFoe.get(dkey(split, t0.name)) ?? [], 2, nCands.length && ballSpeed(nCands[0]));
          if (!nCands.length || !sCands.length) {
            recordDrop(fam4, !nCands.length ? 'no_normal_donor' : 'no_strong_donor');
          } else {
            // Only one variant can claim this base and its donors.
            let pooledAtTick = false;
            // Simulator-first search: the engine decides contact from stub
            // options (it only reads the option key), so each (candidate,
            // donor pair, geometry) is proven BEFORE any ask is built. Asks
            // (+ menu, audit) run only for sim-proven combos.
            const stubOpts = (key) => ({ [key]: 1 });
            const swingArena = (tGap) => {
              const tNear = syncThreat({
                ...t0, x: a.me.x + sign * tGap, dx: sign * tGap, gap: tGap,
                range: Math.hypot(tGap, 0), z: a.me.z, dz: 0, zGap: 0,
                infront: true, aligned: true, facing: foeFacing, frame: 0, waiting: 0, blink: 0,
              });
              const meFace = { ...a.me, facing: meFacing };  // meFacing is a word
              return { tNear, meFace, arena: { ...a, me: meFace, threats: [tNear], answerTicks: 2 } };
            };
            const swingEndOf = (cand, arena) => {
              let end = null;
              for (const part of combatMove(cand.key, arena, profile) ?? []) {
                for (const smp of part.samples ?? []) {
                  if (smp.tick != null && (end == null || smp.tick > end)) end = smp.tick;
                }
              }
              return end;
            };
            const proveCombo = (cand, dN, dS, tNear, meFace, dist, yBall) => {
              const mkBall = (d) => ({
                slot: 50 + (varCounters.f4 % 7), id: d.ball.id, name: d.ball.name, type: 3, frame: d.ball.frame, hp: d.ball.hp, waiting: d.ball.waiting, facing: foeFacing,
                x: a.me.x + sign * dist, y: yBall, z: a.me.z, dx: sign * dist, dz: 0, dy: yBall,
                gap: dist, zGap: 0, yGap: Math.abs(yBall), range: dist, side: sign >= 0 ? 'right' : 'left',
                infront: true, aligned: true, group: t0.team ?? 2, energy: true, inFlight: true,
                closing: true, passed: false, hostile: true, speed: ballSpeed(d), pace: ballSpeed(d), vz: 0,
              });
              const bA = mkBall(dN);
              const bB = mkBall(dS);
              INJECTED.add(bA);
              INJECTED.add(bB);
              const arenaA = { ...a, me: meFace, threats: [tNear], answerTicks: 2, energy: [bA], flying: [bA] };
              const arenaB = { ...a, me: meFace, threats: [tNear], answerTicks: 2, energy: [bB], flying: [bB] };

              const simB = engineTargets(arenaB, profile, stubOpts(cand.key), []);

              const vB = simB[cand.key]?.values;

              const hasM1 = vB?.meet_ours === 'no_meeting' && (simB[cand.key]?.rules ?? []).includes('M1');
              const hasUs = vB?.us != null && vB.us !== 'missed' && vB.us !== 'no_contact';
              const bOk = hasM1 && hasUs;
              if (!bOk || foeObjects(arenaB).length !== 1 || foeObjects(arenaA).length !== 1)
                return { ok: false, vB, hasM1 };
              const vA = engineTargets(arenaA, profile, stubOpts(cand.key), [])[cand.key]?.values;
              const aOk = vA?.meet_ours === 'goes_on'
                && ['sent_back', 'sent_back_homes', 'stops', 'turned_sent_back'].includes(vA?.meet_theirs);
              return { arenaA, arenaB, tNear, meFace, bA, bB, vA, vB, simB, ok: aOk && bOk, aOk, hasM1 };
            };
            for (const cand of strikeCands) {
              if (pooledAtTick) break;
              if (!needV(cand.variant)) continue;
              const varIdx = varCounters.f4++;
              // Staged geometries to search (far + close): both boards of a
              // pair always share one geometry; only the ball class differs.
              const tGaps = [...new Set([
                Math.max(40, Math.min(cand.reach - 2, 58)) - (varIdx % 4) * 4,
                Math.max(32, Math.min(cand.reach - 2, 44)),
              ])];
              let pooledCand = false;
              pairLoop:
              for (const tGap of tGaps) {
                const { tNear, meFace, arena } = swingArena(tGap);
                const send = swingEndOf(cand, arena);
                if (send == null) {
                  recordDrop(fam4, `swing_not_simulatable:${cand.variant}`);
                  continue;
                }
                // Order strong donors per normal donor by speed match: the
                // shared distance must land both balls inside the swing
                // window, so mismatched speeds can never both prove.
                const sBySpeed = (dN) => [...sCands].sort((p, q) =>
                  Math.abs(ballSpeed(p) - ballSpeed(dN)) - Math.abs(ballSpeed(q) - ballSpeed(dN)));
                for (const dN of nCands) {
                  // Distance centers both arrivals on the swing's end tick.
                  const vPair = (ballSpeed(dN) + ballSpeed(sBySpeed(dN)[0])) / 2 || ballSpeed(dN);
                  const distsFor = [...new Set(
                    [0.7, 0.85, 1.0, 1.15, 1.3].map((mul) => Math.max(60, Math.round(vPair * send * mul)))
                  )];
                  for (const dS of sBySpeed(dN)) {
                    // Donor heights first, then the standard torso heights.
                    const yCands = [...new Set([dN.ball.y ?? 0, dS.ball.y ?? 0, -27, -20])];
                    for (const dist of distsFor) {
                      for (const yBall of yCands) {
                      const r = proveCombo(cand, dN, dS, tNear, meFace, dist, yBall);
                      if (!r.ok) {
                        recordDrop(fam4, !r.vB?.meet_ours
                          ? `no_meeting_in_sim:${cand.variant}`
                          : (r.aOk === false ? `a_strike_not_proven:${cand.variant}`
                            : (!r.hasM1 ? `b_no_pass_through:${cand.variant}` : `b_hit_not_proven:${cand.variant}`)));
                        continue;
                      }
                      // Sim-proven: now build the real asks (menu, audit).
                      const A = buildStudentAsk(r.arenaA, a.me.name);
                      const B = buildStudentAsk(r.arenaB, a.me.name);
                      if (!(cand.key in A.options) || !(cand.key in B.options)) {
                        recordDrop(fam4, `strike_not_offered:${cand.variant}`);
                        continue;
                      }
                      const whatA = (A.state.danger ?? [])[0]?.what ?? '';
                      const whatB = (B.state.danger ?? [])[0]?.what ?? '';
                      if (!(whatA.startsWith('a normal ball')) || !(whatB.startsWith('a piercing ball') || whatB.startsWith('a ball-breaker'))) {
                        recordDrop(fam4, `danger_word_mismatch:${cand.variant}`);
                        continue;
                      }
                      const check = auditPair(fam4, A, B, [cand.key], profile, { variant: cand.variant });
                      if (check.ok) {
                        DONOR_USED.add(dkeyOf(dN));
                        DONOR_USED.add(dkeyOf(dS));
                        pooledAtTick = true;
                        pooledCand = true;
                        recordCollected(split, fam4, info.run, tick, {
                          family: fam4, variant: cand.variant, id, run: info.run, names,
                          verification: 'frame_simulator',
                          evidence: {
                            A: { run: dN.run, tick: dN.tick, foe: t0.name, ball: { id: dN.ball.id, name: dN.ball.name, frame: dN.ball.frame }, meet: r.vA },
                            B: {
                              run: dS.run, tick: dS.tick, foe: t0.name, ball: { id: dS.ball.id, name: dS.ball.name, frame: dS.ball.frame },
                              meet: r.vB, rules: r.simB[cand.key]?.rules, strike_contact_tick: r.simB[cand.key]?.tick,
                            },
                          },
                          ruled_out: [cand.key], bad_side: 'B',
                          why: `The same foe (${t0.name}) staged inside strike reach with ${dN.ball.name} (a normal ball, A) versus ${dS.ball.name} (a strong ball, B), both real balls from same-split moments at ${dist}px. The simulator proves the ${cand.variant === 'plain' ? 'plain swing' : `special ${cand.key}`} sends the normal ball back (B3/B5) but the strong ball goes through the swing (M1) and hits us (${r.vB.us}).`,
                          A, B, diff: check.diff,
                        }, prioBase, { source });
                        break pairLoop;
                      }
                      }
                    }
                  }
                }
              }
              if (!pooledCand) recordDrop(fam4, `no_donor_pair_proved:${cand.variant}`);
            }

          }
        }
      }
    }


    // ---- shared ball-swap construction (mirrors the landed
    // incoming_piercing_vs_our_normal family) ----
    // One side keeps the real moment (real inbound ball owned by the real
    // foe); the other swaps that ball for a same-split donor ball of a
    // different class at the same geometry (speed and frame from the donor,
    // small y shifts so the lanes meet), optionally swapping the foe to the
    // donor ball's real owner. The good board is the one where the ruled-out
    // options actually work; the row always shows A = good, B = bad.
    const SHIFTS = [0, 3, 6, 9, 12, -3, -6, -9];
    const nearBase = (ds, what, gap) => (ds ?? []).some((d) => (d.what === what || d.what?.startsWith(what + ' '))
      && Math.abs(d.distance - Math.round(gap)) <= 8);
    function buildBallSwapPair({
      fam, split, info, tick, a, t0, profile, baseBall, donorCands, swapFoe,
      candidates, proveGood, proveBad, goodBoard, baseWord, donorWord, variant, why,
    }) {
      const meta = variant ? { variant } : {};
      // Facing is a word ('right'/'left'), never a number: the engine's
      // direction() maps the word to a sign and null otherwise, so a numeric
      // facing makes sampleOf() return null and the foe body is lost
      // (engine-targets.mjs:36,378). Keep the sign separate.
      const meFace = { ...a.me, facing: (t0.x - a.me.x) >= 0 ? 'right' : 'left' };
      const tFaceBase = syncThreat({ ...t0, frame: 0, waiting: 0, infront: true });
      const tFaceSwap = syncThreat(swapFoe
        ? { ...t0, id: idForName(swapFoe), name: swapFoe, frame: 0, waiting: 0, infront: true }
        : { ...t0, frame: 0, waiting: 0, infront: true });
      const arenaBase = { ...a, me: meFace, threats: [tFaceBase], answerTicks: 2 };
      const askBase = buildStudentAsk(arenaBase, a.me.name);
      const cands = candidates(askBase);
      if (!cands.length) { recordDrop(fam, 'no_candidate_options'); return; }
      if (!loneBallOnLane(arenaBase, baseBall.id)) { recordDrop(fam, 'base_not_lone_ball'); return; }
      const targetBase = engineTargets(arenaBase, profile, sub(askBase.options, cands), []);
      const goodOnBase = cands.filter((k) => proveGood(targetBase[k]?.values));
      const badOnBase = cands.filter((k) => proveBad(targetBase[k]?.values));
      if (goodBoard === 'base' && !goodOnBase.length) {
        recordDrop(fam, targetBase[cands[0]]?.values?.meet_ours ? 'a_collision_not_confirmed' : 'a_no_meeting_in_sim');
        return;
      }
      if (goodBoard === 'swap' && goodOnBase.length === cands.length) {
        // Nothing changes between boards for any candidate: no pair here.
        recordDrop(fam, 'no_candidate_proved_on_swap_board');
        return;
      }
      if (!nearBase(askBase.state.danger, baseWord, baseBall.gap)) { recordDrop(fam, 'base_danger_mismatch'); return; }
      for (const donor of donorCands) {
        for (const dy of SHIFTS) {
          const bB = donorBall(baseBall, donor, (baseBall.y ?? 0) + dy);
          // The JSON round-trip gives energy and flying different objects with
          // the same slot, and foeObjects() takes flying first
          // (engine-targets.mjs:368). Swap by slot+id in every list, or the
          // original ball survives in flying and the donor never meets anything.
          const arenaSwap = {
            ...a, me: meFace, threats: [tFaceSwap], answerTicks: 2,
            energy: swapBallBySlot(a.energy, baseBall, bB),
            flying: swapBallBySlot(a.flying, baseBall, bB),
            ownEnergy: swapBallBySlot(a.ownEnergy, baseBall, bB),
          };
          const swapAudit = donorSwapAudit({ arenaSwap, baseBall, donor, t0, dy, swapFoe });
          if (swapAudit) { recordDrop(fam, `swap_audit:${swapAudit}`); continue; }
          const oneBall = loneBallOnLane(arenaSwap, donor.ball.id);
          if (!oneBall) { recordDrop(fam, 'swap_not_lone_ball'); continue; }
          const targetSwap = engineTargets(arenaSwap, profile, sub(askBase.options, cands), []);
          if (ambiguousAny(targetSwap, cands)) { recordDrop(fam, 'swap_ambiguous_contact'); continue; }
          const ruledOut = goodBoard === 'base'
            ? goodOnBase.filter((k) => proveBad(targetSwap[k]?.values))
            : cands.filter((k) => proveGood(targetSwap[k]?.values) && badOnBase.includes(k));
          if (!ruledOut.length) {
            recordDrop(fam, targetSwap[cands[0]]?.values?.meet_ours ? 'b_collision_not_confirmed' : 'b_no_meeting_in_sim');
            continue;
          }
          const askSwap = buildStudentAsk(arenaSwap, a.me.name);
          if (!ruledOut.every((k) => k in askSwap.options)) { recordDrop(fam, 'b_option_key_mismatch'); continue; }
          const donorWord2 = typeof donorWord === 'function' ? donorWord(donor) : donorWord;
          if (!nearBase(askSwap.state.danger, donorWord2, baseBall.gap)) { recordDrop(fam, 'b_danger_mismatch'); continue; }
          const A = goodBoard === 'base' ? askBase : askSwap;
          const B = goodBoard === 'base' ? askSwap : askBase;
          const targetGood = goodBoard === 'base' ? targetBase : targetSwap;
          const targetBad = goodBoard === 'base' ? targetSwap : targetBase;
          const goodInfo = goodBoard === 'base'
            ? { run: info.run, tick, foe: t0.name, ball: { id: baseBall.id, name: baseBall.name ?? `obj${baseBall.id}`, frame: baseBall.frame } }
            : { run: donor.run, tick: donor.tick, foe: swapFoe ?? t0.name, ball: { id: donor.ball.id, name: donor.ball.name, frame: donor.ball.frame }, y_shift: dy };
          const badInfo = goodBoard === 'base'
            ? { run: donor.run, tick: donor.tick, foe: swapFoe ?? t0.name, ball: { id: donor.ball.id, name: donor.ball.name, frame: donor.ball.frame }, y_shift: dy }
            : { run: info.run, tick, foe: t0.name, ball: { id: baseBall.id, name: baseBall.name ?? `obj${baseBall.id}`, frame: baseBall.frame } };
          const check = auditPair(fam, A, B, ruledOut, profile, meta);
          if (check.ok) {
            DONOR_USED.add(`${donor.run}/${donor.tick}/${donor.ball.id}`);
            recordCollected(split, fam, info.run, tick, {
              family: fam, id, run: info.run, names,
              verification: 'frame_simulator',
              ...(variant ? { variant } : {}),
              evidence: {
                A: { ...goodInfo, meet: Object.fromEntries(ruledOut.map((k) => [k, targetGood[k].values])) },
                B: { ...badInfo, meet: Object.fromEntries(ruledOut.map((k) => [k, targetBad[k].values])) },
              },
              ruled_out: ruledOut, bad_side: 'B',
              why: why(donor, dy),
              A, B, diff: check.diff,
            }, prioBase, { source });
            return;
          }
        }
      }
      recordDrop(fam, 'no_donor_proved');
    }

    // No-incoming variant (council family 1, A side "or no incoming ball"):
    // the base board is the real moment with no on-line ball at all - the ice
    // blast simply fires and flies on; the swap board transplants a real
    // same-split strong ball between us and the foe, which stops the blast and
    // goes on. Every ball is real; only its placement is synthetic, and the
    // simulator must prove the meeting on the swap board.
    function buildNoIncomingPair({
      fam, split, info, tick, a, t0, profile, donorCands, swapFoe,
      candidates, proveConvert, proveSwap, donorWord, why,
    }) {
      const meFace = { ...a.me, facing: (t0.x - a.me.x) >= 0 ? 'right' : 'left' };
      const sign = (t0.x - a.me.x) >= 0 ? 1 : -1;
      const tFaceBase = syncThreat({ ...t0, frame: 0, waiting: 0, infront: true });
      const tFaceSwap = syncThreat(swapFoe
        ? { ...t0, id: idForName(swapFoe), name: swapFoe, frame: 0, waiting: 0, infront: true }
        : { ...t0, frame: 0, waiting: 0, infront: true });
      const arenaBase = { ...a, me: meFace, threats: [tFaceBase], answerTicks: 2 };
      const askBase = buildStudentAsk(arenaBase, a.me.name);
      const cands = candidates(askBase);
      if (!cands.length) { recordDrop(fam, 'no_candidate_options'); return; }
      const targetBase = engineTargets(arenaBase, profile, sub(askBase.options, cands), []);
      // A is the real moment with no on-line ball: the blast flies on, proven
      // by walking its own flight samples against every real object's track
      // (clearFlight). An empty verdict alone is not that proof - a spent or
      // unsimulatable cast also returns nothing.
      const goodOnBase = cands.filter((k) => clearFlight(arenaBase, profile, k)
        && (targetBase[k]?.values == null || targetBase[k].values.meet_ours === 'no_meeting'));
      if (!goodOnBase.length) {
        recordDrop(fam, targetBase[cands[0]]?.values?.meet_ours ? 'a_collision_not_confirmed' : 'a_no_meeting_in_sim');
        return;
      }
      for (const donor of donorCands) {
        for (const frac of [0.6, 0.75, 0.45]) {
          const dist = Math.max(60, Math.round(t0.gap * frac));
          if (dist >= t0.gap) continue;
          const y = donor.ball.y;
          const bB = {
            slot: 50, id: donor.ball.id, name: donor.ball.name, type: 3, frame: donor.ball.frame, hp: donor.ball.hp, waiting: donor.ball.waiting,
            x: a.me.x + sign * dist, y, z: a.me.z, dx: sign * dist, dz: 0, dy: y,
            gap: dist, zGap: 0, yGap: Math.abs(y), range: dist, side: sign >= 0 ? 'right' : 'left',
            infront: true, aligned: true, group: t0.team ?? 2, energy: true, inFlight: true,
            closing: true, passed: false, hostile: true, vz: 0,
            facing: sign >= 0 ? 'left' : 'right',
            speed: donorSpeed(donor), pace: donorSpeed(donor),
          };
          INJECTED.add(bB);
          const arenaSwap = {
            ...a, me: meFace, threats: [tFaceSwap], answerTicks: 2,
            energy: [bB], flying: [bB],
          };
          if (foeObjects(arenaSwap).length !== 1) continue;
          // The swap board holds exactly this one ball, so a meet on it is
          // necessarily the transplanted donor's contact.
          const targetSwap = engineTargets(arenaSwap, profile, sub(askBase.options, cands), []);
          const ruledOut = goodOnBase.filter((k) => proveSwap(targetSwap[k]?.values));
          if (!ruledOut.length) {
            recordDrop(fam, targetSwap[cands[0]]?.values?.meet_ours ? 'b_collision_not_confirmed' : 'b_no_meeting_in_sim');
            continue;
          }
          const askSwap = buildStudentAsk(arenaSwap, a.me.name);
          if (!ruledOut.every((k) => k in askSwap.options)) { recordDrop(fam, 'b_option_key_mismatch'); continue; }
          const donorWord2 = typeof donorWord === 'function' ? donorWord(donor) : donorWord;
          if (!nearBase(askSwap.state.danger, donorWord2, dist)) { recordDrop(fam, 'b_danger_mismatch'); continue; }
          // Prefer an explicit B6 conversion when this same caster owns a
          // normal ball too. Keep the exact strong-ball position and height.
          // Both donor moments and the source board remain exclusive claims.
          const normals = DONORS.normalByFoe.get(dkey(split, tFaceSwap.name)) ?? [];
          const tried = new Set();
          for (const normal of normals) {
            if (!ICE_TURNS.has(normal.ball.id) || DONOR_USED.has(`${normal.run}/${normal.tick}/${normal.ball.id}`)
                || (normal.run === donor.run && normal.tick === donor.tick)) continue;
            const phase = [normal.ball.id, normal.ball.frame, donorSpeed(normal), normal.ball.waiting, normal.ball.hp].join('/');
            if (tried.has(phase)) continue;
            tried.add(phase);
            const bA = donorBall(bB, normal, y);
            INJECTED.add(bA);
            const arenaA = { ...arenaSwap, energy: [bA], flying: [bA] };
            const sim = engineTargets(arenaA, profile, sub(askSwap.options, ruledOut), []);
            const keys = ruledOut.filter((k) => proveConvert(sim[k]?.values));
            if (!keys.length) continue;
            const A = buildStudentAsk(arenaA, a.me.name);
            if (!nearBase(A.state.danger, 'a normal ball', dist)) continue;
            const check = auditPair(fam, A, askSwap, keys, profile, {});
            if (!check.ok) continue;
            const receipt = (d, out) => ({
              run: d.run, tick: d.tick, foe: d.foeName, ball: d.ball, distance: dist, y_shift: y - d.ball.y,
              meet: Object.fromEntries(keys.map((k) => [k, out[k].values])),
            });
            for (const d of [normal, donor]) DONOR_USED.add(`${d.run}/${d.tick}/${d.ball.id}`);
            recordCollected(split, fam, info.run, tick, {
              family: fam, id, run: info.run, names: a.me.name + ' vs ' + tFaceSwap.name,
              verification: 'frame_simulator', variant: 'conversion',
              evidence: { A: receipt(normal, sim), B: receipt(donor, targetSwap) },
              ruled_out: keys, bad_side: 'B', A, B: askSwap, diff: check.diff,
              why: 'At identical placement the ice blast returns the normal ball as ice and continues. The strong ball passes through and stops the blast.',
            });
            return;
          }
          const check = auditPair(fam, askBase, askSwap, ruledOut, profile, { variant: 'no_incoming' });
          if (check.ok) {
            DONOR_USED.add(`${donor.run}/${donor.tick}/${donor.ball.id}`);
            recordCollected(split, fam, info.run, tick, {
              family: fam, id, run: info.run, names,
              verification: 'frame_simulator',
              variant: 'no_incoming',
              evidence: {
                A: { run: info.run, tick, foe: t0.name, ball: null, meet: Object.fromEntries(ruledOut.map((k) => [k, targetBase[k]?.values])) },
                A_clear_flight: Object.fromEntries(ruledOut.map((k) => [k, clearFlight(arenaBase, profile, k)])),
                B: { run: donor.run, tick: donor.tick, foe: swapFoe ?? t0.name, ball: { id: donor.ball.id, name: donor.ball.name, frame: donor.ball.frame }, y_shift: 0, meet: Object.fromEntries(ruledOut.map((k) => [k, targetSwap[k].values])) },
              },
              ruled_out: ruledOut, bad_side: 'B',
              why: why(donor, 0),
              A: askBase, B: askSwap, diff: check.diff,
            }, prioBase, { source });
            return;
          }
        }
      }
      recordDrop(fam, 'no_donor_proved');
    }

    // ---- family 1: ice_into_strong_ball ----
    // me Freeze. Forward: a real inbound B6-convertible ball (ICE_TURNS from
    // interactions.mjs; Firen's 210 is not in it - ice vs fire is both-stop,
    // B7, and is never built as a conversion). Good board: our ice blast turns
    // it to ice and it flies back at the foe while ours goes on (B6). Bad
    // board: the same foe's real strong ball (or a swapped foe's) destroys the
    // blast and goes on (B1+B2). Reverse: real inbound strong ball (bad board)
    // against a real convertible ball at the same geometry (good board).
    if (source === 'arena' && SHOOTERS.ice.has(a.me.name) && myStand && !a.held
        && !unhittable(t0) && (t0.gap ?? 999) >= 60 && cleanLane
        && canCollect(split, 'ice_into_strong_ball', info.run, tick, 20)) {
      funnel(split, 'ice_into_strong_ball', 'entered');
      const live = [...(a.energy ?? []), ...(a.flying ?? [])];
      const theirs = live.filter((o) => o.group !== a.me.team && isRealInboundBall(o, t0))
        .sort((p, q) => p.gap - q.gap);
      const cand = (cls, ids) => theirs.find((o) => onLineNear(o, 60) && ballClsOf(o) === cls && (!ids || ids.has(o.id))) ?? null;
      const baseConv = cand('normal', ICE_TURNS);
      const baseStrong = cand('piercing') ?? cand('breaker');
      const speedOrdered = (list, base) => (base
        ? list.filter((d) => !DONOR_USED.has(`${d.run}/${d.tick}/${d.ball.id}`)).sort((p, q) => Math.abs(p.ball.speed - base.speed) - Math.abs(q.ball.speed - base.speed)).slice(0, 4)
        : []);
      const iceCands = (A) => Object.keys(A.options).filter((k) => {
        const m = moveForOptionKey(profile, k);
        return m && ballClassOf(m) === 'ice' && !m.form
          && ((m.mp ?? 0) + MP_MARGIN <= a.me.mp || !!m.allowedWhenShort);
      });
      const strongWordOf = (d) => (ballClsOf(d.ball) === 'breaker' ? 'a ball-breaker' : 'a piercing ball');
      const aConvert = (v) => v?.meet_ours === 'goes_on' && v?.meet_theirs === 'turned_sent_back';
      const bSwallowed = (v) => v?.meet_ours === 'stops' && v?.meet_theirs === 'goes_on';
      const why1 = (donor, dy) => `Our real ice blast against a real ball at ${Math.round(baseConv?.gap ?? baseStrong?.gap ?? 0)}: a B6-convertible ball turns to ice and flies back while ours goes on (A), a strong ball (${donor.ball.name}) wipes out the blast and flies on (B). Both balls are real same-split moments; the simulator proves each side.${dy ? ` The swapped ball rides ${dy}px off the real ball's height so the lanes meet (x/z gap identical); the rank rule is height-free.` : ''}`;

      if (baseConv) {
        const sameFoeStrong = speedOrdered(DONORS.strongByFoe.get(dkey(split, t0.name)) ?? [], baseConv);
        if (sameFoeStrong.length) {
          buildBallSwapPair({
            fam: 'ice_into_strong_ball', split, info, tick, a, t0, profile,
            baseBall: baseConv, donorCands: sameFoeStrong, swapFoe: null, goodBoard: 'base',
            candidates: iceCands, proveGood: aConvert, proveBad: bSwallowed,
            baseWord: 'a normal ball', donorWord: strongWordOf, why: why1,
          });
        } else {
          // Foe has no strong ball of his own: swap the foe to a real strong
          // ball's owner for the bad board (landed-family foe-swap pattern).
          const swapOwners = ['John', 'Henry', 'Louis']
            .map((n) => [n, speedOrdered(DONORS.strongByFoe.get(dkey(split, n)) ?? [], baseConv)])
            .filter(([, l]) => l.length);
          if (swapOwners.length) {
            buildBallSwapPair({
              fam: 'ice_into_strong_ball', split, info, tick, a, t0, profile,
              baseBall: baseConv, donorCands: swapOwners[0][1], swapFoe: swapOwners[0][0], goodBoard: 'base',
              candidates: iceCands, proveGood: aConvert, proveBad: bSwallowed,
              baseWord: 'a normal ball', donorWord: strongWordOf, why: why1,
            });
          } else {
            recordDrop('ice_into_strong_ball', 'no_strong_donor');
          }
        }
      } else if (baseStrong) {
        const strongWord = ballClsOf(baseStrong) === 'breaker' ? 'a ball-breaker' : 'a piercing ball';
        const sameFoeConv = speedOrdered(
          (DONORS.normalByFoe.get(dkey(split, t0.name)) ?? []).filter((d) => ICE_TURNS.has(d.ball.id)), baseStrong);
        if (sameFoeConv.length) {
          buildBallSwapPair({
            fam: 'ice_into_strong_ball', split, info, tick, a, t0, profile,
            baseBall: baseStrong, donorCands: sameFoeConv, swapFoe: null, goodBoard: 'swap',
            candidates: iceCands, proveGood: aConvert, proveBad: bSwallowed,
            baseWord: strongWord, donorWord: 'a normal ball', why: why1,
          });
        } else {
          recordDrop('ice_into_strong_ball', 'no_convertible_donor');
        }
      } else if (!live.length && !a.ownEnergy?.length
          && pools.ice_into_strong_ball[split].filter((r) => r.variant === 'no_incoming').length
            < TARGETS.ice_into_strong_ball[split] / 2) {
        // Council family 1, A side "or no incoming ball": no usable on-line
        // ball here at all, so the good board is the bare blast and the bad
        // board transplants a real strong ball (same foe first, else swap the
        // foe to a real strong-ball owner).
        const noInDonors = ((DONORS.strongByFoe.get(dkey(split, t0.name)) ?? []).length
          ? DONORS.strongByFoe.get(dkey(split, t0.name))
          : (['John', 'Henry', 'Louis']
            .map((n) => DONORS.strongByFoe.get(dkey(split, n)) ?? [])
            .find((l) => l.length)) ?? [])
          .filter((d) => d.split === split && !DONOR_USED.has(`${d.run}/${d.tick}/${d.ball.id}`))
          .sort((p, q) => Math.abs(p.ball.speed - 18) - Math.abs(q.ball.speed - 18))
          .slice(0, 4);
        if (!noInDonors.length) {
          recordDrop('ice_into_strong_ball', 'no_strong_donor');
        } else {
          buildNoIncomingPair({
            fam: 'ice_into_strong_ball', split, info, tick, a, t0, profile,
            donorCands: noInDonors,
            swapFoe: (DONORS.strongByFoe.get(dkey(split, t0.name)) ?? []).some((d) => noInDonors.includes(d)) ? null : noInDonors[0].foeName,
            // Prefer proven conversion. Otherwise verify the clear cast directly.
            candidates: iceCands, proveConvert: aConvert,
            proveSwap: bSwallowed, donorWord: strongWordOf,
            why: (donor, dy) => `Our real ice blast fires at ${t0.name} with no incoming ball and flies on (A); with ${donor.foeName}'s real strong ball (${donor.ball.name}) from ${donor.run}/${donor.tick} transplanted onto the same line, the blast stops and the ball goes on (B). Both boards are one labeled fact apart: whether a strong ball meets our blast (B1+B2). The simulator proves each side.${dy ? ` The ball rides ${dy}px off our line so the lanes meet (x/z gap identical); the rank rule is height-free.` : ''}`,
          });
        }
      } else {
        recordDrop('ice_into_strong_ball', 'no_base_ball');
      }
    }


    // ---- family 2: incoming_piercing_vs_our_normal ----
    // me a normal-ball shooter (never Freeze: his blast is the conversion
    // family). Good board: the real foe's real inbound normal ball, which our
    // normal ball wipes out (B1+B3). Bad board: a real piercing ball (Henry's
    // 208 super arrow or John's 214 disk) at the same geometry - our ball is
    // destroyed and the piercing ball goes on (B1+B2, rank piercing > normal).
    // The bad board swaps the foe to the piercing ball's real owner, unless
    // that owner is already the foe (or is us - no staged mirrors).
    if (source === 'arena' && SHOOTERS.normal.has(a.me.name) && myStand && !a.held
        && !unhittable(t0) && (t0.gap ?? 999) >= 100 && cleanLane
        && canCollect(split, 'incoming_piercing_vs_our_normal', info.run, tick, 20)) {
      funnel(split, 'incoming_piercing_vs_our_normal', 'entered');
      const theirs = [...(a.energy ?? []), ...(a.flying ?? [])]
        .filter((o) => o.group !== a.me.team && isRealInboundBall(o, t0) && onLine(o) && ballClsOf(o) === 'normal')
        .sort((p, q) => p.gap - q.gap);
      const baseBall = theirs[0] ?? null;
      if (!baseBall) {
        recordDrop('incoming_piercing_vs_our_normal', 'no_base_ball');
      } else {
        const piercers = [
          ...(DONORS.arrowByFoe.get(dkey(split, 'Henry')) ?? []),
          ...((DONORS.strongByFoe.get(dkey(split, 'John')) ?? []).filter((d) => ballClsOf(d.ball) === 'piercing')),
        ]
          .filter((d) => d.split === split && d.foeName !== a.me.name && !DONOR_USED.has(`${d.run}/${d.tick}/${d.ball.id}`))
          .sort((p, q) => Math.abs(p.ball.speed - baseBall.speed) - Math.abs(q.ball.speed - baseBall.speed))
          .slice(0, 4);
        if (!piercers.length) {
          recordDrop('incoming_piercing_vs_our_normal', 'no_piercing_donor');
        } else {
          const shotCands = (A) => Object.keys(A.options).filter((k) => {
            const m = moveForOptionKey(profile, k);
            return m && isNormalBallMove(m) && !m.form
              && ((m.mp ?? 0) + MP_MARGIN <= a.me.mp || !!m.allowedWhenShort);
          });
          // One pair per donor owner at most per moment: swapping the foe to
          // the donor's real owner keeps ownership honest on both boards.
          const byOwner = new Map();
          for (const d of piercers) {
            if (!byOwner.has(d.foeName)) byOwner.set(d.foeName, []);
            byOwner.get(d.foeName).push(d);
          }
          const before2 = pools.incoming_piercing_vs_our_normal[split].length;
          for (const [owner, ds] of byOwner) {
            if (pools.incoming_piercing_vs_our_normal[split].length > before2) break;
            const swapFoe = owner === t0.name ? null : owner;
            buildBallSwapPair({
              fam: 'incoming_piercing_vs_our_normal', split, info, tick, a, t0, profile,
              baseBall, donorCands: ds, swapFoe, goodBoard: 'base',
              candidates: shotCands,
              proveGood: (v) => v?.meet_ours === 'stops' && v?.meet_theirs === 'stops',
              proveBad: (v) => v?.meet_ours === 'stops' && v?.meet_theirs === 'goes_on',
              baseWord: 'a normal ball', donorWord: 'a piercing ball',
              why: (donor, dy) => `A real inbound normal ball from ${t0.name} at ${Math.round(baseBall.gap)}: our normal ball wipes it out (A). Against ${donor.foeName}'s real piercing ball (${donor.ball.name}) from ${donor.run}/${donor.tick} at the same geometry, our normal ball is destroyed and the piercing ball flies on (B). Same-split donors; the simulator proves both boards (B1/B3 vs B1/B2).${dy ? ` The piercing ball rides ${dy}px off the normal ball's height so the lanes meet (x/z gap identical).` : ''}`,
            });
          }
          if (pools.incoming_piercing_vs_our_normal[split].length === before2) {
            recordDrop('incoming_piercing_vs_our_normal', 'no_donor_proved_owner_loop');
          }
        }
      }
    }


    // ---- family 3: our_piercing_vs_breaker ----
    const fam = 'our_piercing_vs_breaker';
    if (source === 'arena' && SHOOTERS.piercing.has(a.me.name) && myStand && !a.held
        && !unhittable(t0) && cleanLane && !a.energy?.length && !a.ownEnergy?.length && !a.flying?.length
        && canCollect(split, fam, info.run, tick, 20)
        && pools[fam][split].filter((r) => r.run === info.run).length < MAX_PER_RUN) {
      funnel(split, fam, 'entered');
      const me = { ...a.me, facing: sign > 0 ? 'right' : 'left' };
      const keys = (profile.moves ?? []).filter((m) => ballClassOf(m) === 'piercing'
        && !m.form && me.mp >= (m.mp ?? 0) + MP_MARGIN).map((m) => 'special_' + label(m));
      if (!keys.length) continue;
      const width = a.stageWidth ?? info.stageWidth;
      // Solve for a collision before the incoming ball reaches our body.
      // Start with the short-lived breaker. Each phase must still be live
      // on the original cast's timeline when the two projectiles touch.
      function proveCast(cls, gap, key) {
        const owners = [...SHOOTERS[cls]];
        for (let n = 0; n < owners.length; n++) {
          const name = owners[(tick + n) % owners.length];
          if (name === me.name) continue;
          const caster = syncThreat({ ...t0, id: idForName(name), name, x: me.x + sign * gap,
            dx: sign * gap, z: me.z, dz: 0, zGap: 0, y: 0, gap, range: gap,
            aligned: true, infront: true, facing: sign > 0 ? 'left' : 'right', frame: 0, waiting: 0 });
          const kit = profileFor(name);
          const start = { ...a, me: caster, threats: [me], stageWidth: width, answerTicks: 2 };
          for (const move of kit.moves ?? []) {
            if (ballClassOf(move) !== cls || move.form || !(caster.mp >= (move.mp ?? 0) + MP_MARGIN)) continue;
            const cast = 'special_' + label(move);
            for (const part of combatMove(cast, start, kit) ?? []) {
              const path = part.samples ?? [];
              for (let age = 0; age < Math.min(cls === 'normal' ? 30 : 4, path.length - 1); age++) {
                const sample = path[age];
                const { id, frame, x, y, z } = sample;
                if (age && frame.id === path[age - 1].frame.id) continue;
                if (ballClsOf({ id, frame: frame.id }) !== cls || !OWNERS.get(id)?.has(caster.id)) continue;
                const vx = path[age + 1].x - x, speed = Math.abs(vx), dist = sign * (x - me.x);
                if (!(vx * sign < 0 && dist > 0 && dist < gap) || z !== me.z) continue;
                const ball = { id, frame: frame.id, name: frame.name, slot: 50, type: 3, x, y, z,
                  vx, speed, pace: speed, facing: caster.facing, group: caster.team, dx: x - me.x,
                  dy: y, dz: 0, gap: dist, range: dist, zGap: 0, yGap: Math.abs(y), side: me.facing,
                  energy: true, inFlight: true, hostile: true, closing: true, aligned: true, infront: true, passed: false };
                INJECTED.add(ball);
                const arena = { ...a, me, threats: [caster], stageWidth: width, answerTicks: 2, energy: [ball], flying: [ball] };
                const tracks = foeObjects(arena);
                if (tracks.length !== 1 || tracks[0].object !== ball) continue;
                const hit = engineTargets(arena, profile, { [key]: 1 }, [])[key];
                if (hit?.tick == null || hit.ambiguous || hit.tick >= (tracks[0].arrival?.tick ?? Infinity)) continue;
                const actual = path.find((s) => s.tick === sample.tick + hit.tick && s.id === id);
                if (!actual || !tracks[0].byTick.get(hit.tick)?.some((s) =>
                  s.frame.id === actual.frame.id && s.x === actual.x && s.y === actual.y && s.z === actual.z)) continue;
                const good = cls === 'normal';
                if (hit.values?.meet_ours !== (good ? 'goes_on' : 'stops')
                    || hit.values.meet_theirs !== (good ? 'stops' : 'goes_on')) continue;
                const ask = buildStudentAsk(arena, me.name);
                if (!(key in ask.options) || !nearBase(ask.state.danger, good ? 'a normal ball' : 'a ball-breaker', dist)) continue;
                return { ask, proof: { run: info.run, tick, foe: name, ball: { id, frame: frame.id, x, y, z },
                  launch: { cast, gap, age, sample_tick: sample.tick }, contact_tick: hit.tick, meet: { [key]: hit.values } } };
              }
            }
          }
        }
      }
      search: for (const key of keys) {
        const gaps = [780, 760, 800, 740, 820, 720, 700];
        for (let n = 0; n < gaps.length; n++) {
          const gap = gaps[(tick + n) % gaps.length];
          if (me.x + sign * gap < 0 || me.x + sign * gap > width) continue;
          const b = proveCast('breaker', gap, key);
          if (!b) continue;
          const g = proveCast('normal', gap, key);
          if (!g) continue;
          const check = auditPair(fam, g.ask, b.ask, [key], profile, {});
          if (!check.ok) continue;
          recordCollected(split, fam, info.run, tick, {
            family: fam, variant: 'piercing_swallowed', id, run: info.run, names: me.name + ' vs ' + g.proof.foe + '/' + b.proof.foe,
            verification: 'frame_simulator', evidence: { A: g.proof, B: b.proof },
            ruled_out: [key], bad_side: 'B', A: g.ask, B: b.ask, diff: check.diff,
            why: 'Staged casts at equal fighter distance. The piercing shot continues through the normal ball and stops against the breaker. Both contacts precede body arrival on the original game trajectories.',
          });
          break search;
        }
      }
    }

  }
}

// ---------- selection ----------
// Diverse by run: at most MAX_PER_RUN rows per run per family (the council's
// five-per-game cap), shuffled before the cap so no single run dominates.
const selectDiverse = (rows, want) => {
  const perRun = new Map();
  const out = [];
  for (const r of shuffle(rows)) {
    const n = perRun.get(r.run) ?? 0;
    if (n >= MAX_PER_RUN) continue;
    perRun.set(r.run, n + 1);
    out.push(r);
    if (out.length >= want) break;
  }
  return out;
};

const selected = { train: {}, dev: {} };
for (const split of ['train', 'dev']) {
  for (const f of FAMILIES) {
    if (f in VARIANT_WANT) {
      // Round-robin across variants with one shared per-run cap (and at most
      // one pair per moment: two variants of the same moment would share an
      // id and double-count exposure).
      const perRun = new Map();
      const usedIds = new Set();
      const out = [];
      const lists = Object.fromEntries(Object.entries(VARIANT_WANT[f])
        .map(([v, want]) => [v, { rows: shuffle(pools[f][split].filter((r) => r.variant === v)), want: want[split] }]));
      const got = Object.fromEntries(Object.keys(lists).map((v) => [v, 0]));
      for (;;) {
        let progress = false;
        for (const v of Object.keys(lists)) {
          if (got[v] >= lists[v].want) continue;
          const nxt = lists[v].rows.find((r) => !usedIds.has(r.id) && (perRun.get(r.run) ?? 0) < MAX_PER_RUN);
          if (!nxt) continue;
          usedIds.add(nxt.id);
          perRun.set(nxt.run, (perRun.get(nxt.run) ?? 0) + 1);
          out.push(nxt);
          got[v]++;
          progress = true;
        }
        if (!progress) break;
      }
      selected[split][f] = out;
    } else {
      selected[split][f] = selectDiverse(pools[f][split], TARGETS[f][split]);
    }
  }
}

// ---------- integrity checks (exit 1 on failure; bad data is never written) ----------
const failures = [];
{
  // Provenance: every run id referenced anywhere in an output line (bases,
  // donors, receipts, why text) must belong to that line's split. A train
  // line never references a val or sealed game; a dev line never references
  // a train or sealed game. Sealed and test-moments games are forbidden
  // everywhere. A hit fails the run before anything is written.
  const RUN_ID_RE = /\b20\d{2}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\b/g;
  const valSet = new Set(SPLIT.val ?? []);
  const sealedSet = new Set(SPLIT.sealed ?? []);
  for (const split of ['train', 'dev']) {
    for (const f of FAMILIES) {
      for (const r of selected[split][f]) {
        const ids = new Set(JSON.stringify(r).match(RUN_ID_RE) ?? []);
        for (const id of ids) {
          if (sealedSet.has(id)) failures.push(`provenance:${split}:${f}:${r.id}:sealed_run:${id}`);
          else if (testRuns.has(id)) failures.push(`provenance:${split}:${f}:${r.id}:test_run:${id}`);
          else if (split === 'train' && valSet.has(id)) failures.push(`provenance:${split}:${f}:${r.id}:val_run:${id}`);
          else if (split === 'dev' && trainRuns.has(id)) failures.push(`provenance:${split}:${f}:${r.id}:train_run:${id}`);
        }
      }
    }
  }
  // The reflecting-strike family requires both variants in both splits.
  for (const split of ['train', 'dev']) {
    for (const v of Object.keys(VARIANT_WANT.reflect_strike_vs_strong_ball)) {
      if (!selected[split].reflect_strike_vs_strong_ball.some((r) => r.variant === v)) {
        failures.push(`missing_variant:${split}:reflect_strike_vs_strong_ball:${v}`);
      }
    }
  }
  const trainSel = new Set(FAMILIES.flatMap((f) => selected.train[f].map((r) => r.run)));
  for (const f of FAMILIES) {
    for (const r of selected.dev[f]) {
      if (trainSel.has(r.run)) failures.push(`overlap_train_dev:${f}:${r.run}`);
    }
  }
  for (const split of ['train', 'dev']) {
    for (const f of FAMILIES) {
      const perRun = new Map();
      for (const r of selected[split][f]) perRun.set(r.run, (perRun.get(r.run) ?? 0) + 1);
      for (const [run, n] of perRun) if (n > MAX_PER_RUN) failures.push(`per_run_cap:${split}:${f}:${run}:${n}`);
      for (const r of selected[split][f]) {
        if (!r.A || !r.B || !r.diff?.length) failures.push(`row_shape:${f}:${r.id}`);
        if (!TAUGHT.has(r.A?.state?.threats?.[0]?.name) || !TAUGHT.has(r.B?.state?.threats?.[0]?.name)) {
          failures.push(`non_taught:${f}:${r.id}`);
        }
        for (const k of r.ruled_out ?? []) {
          if (!(k in (r.A?.options ?? {})) || !(k in (r.B?.options ?? {}))) failures.push(`ruled_out_menu:${f}:${r.id}:${k}`);
        }
      }
    }
  }
}
if (failures.length) {
  console.error('INTEGRITY CHECK FAILURES:');
  for (const f of failures) console.error(`  ${f}`);
  process.exit(1);
}

// ---------- outputs ----------
mkdirSync(OUT_DIR, { recursive: true });
const writeSplit = (split, path) => {
  const rows = FAMILIES.flatMap((f) => selected[split][f]);
  writeFileSync(path, rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''));
  return rows.length;
};
const nTrain = writeSplit('train', TRAIN_OUT);
const nDev = writeSplit('dev', DEV_OUT);

const summarize = (split) => {
  const lines = [];
  for (const f of FAMILIES) {
    const fu = funnels[split][f] ?? { entered: 0, pooled: 0, drops: {} };
    lines.push(`  ${split}/${f}: entered ${fu.entered ?? 0}, pooled ${fu.pooled ?? 0}, selected ${selected[split][f].length} (target ${TARGETS[f][split]})`);
    if (f in VARIANT_WANT) {
      for (const v of Object.keys(VARIANT_WANT[f])) {
        lines.push(`    variant ${v}: pooled ${pools[f][split].filter((r) => r.variant === v).length}, selected ${selected[split][f].filter((r) => r.variant === v).length} (target ${VARIANT_WANT[f][v][split]})`);
      }
    }
  }
  return lines.join('\n');
};
console.log(`train rows: ${nTrain} -> ${TRAIN_OUT}`);
console.log(summarize('train'));
console.log(`dev rows: ${nDev} -> ${DEV_OUT}`);
console.log(summarize('dev'));

// ---------- report ----------
const zeroFamilies = FAMILIES.filter((f) => !selected.train[f].length || !selected.dev[f]);
if (zeroFamilies.length) {
  console.warn(`WARNING: families with zero train or dev pairs (reported failure, never a silent drop): ${zeroFamilies.join(', ')}`);
}

const exampleRow = (split, f) => {
  const r = selected[split][f][0];
  if (!r) return null;
  return {
    id: r.id,
    family: r.family,
    ...(r.variant ? { variant: r.variant } : {}),
    ruled_out: r.ruled_out,
    bad_side: r.bad_side,
    A_danger: (r.A.state.danger ?? []).slice(0, 1),
    B_danger: (r.B.state.danger ?? []).slice(0, 1),
    why: r.why,
  };
};

const report = {
  builder: 'build-flips-reverse-balls.mjs',
  split: SPLIT_PATH,
  catalog: { runs: catalog.length, dev: devRuns.size, train: trainRuns.size },
  donors: {
    mined: donorMined,
    perBucket: Object.fromEntries(Object.entries(DONORS).map(([k, m]) => [k, Object.fromEntries([...m.entries()].map(([foe, l]) => [foe, l.length]))])),
    used: DONOR_USED.size,
  },
  targets: TARGETS,
  families: Object.fromEntries(FAMILIES.map((f) => [f, {
    pooled: { train: pools[f].train.length, dev: pools[f].dev.length },
    selected: { train: selected.train[f].length, dev: selected.dev[f].length },
    funnel: { train: funnels.train[f] ?? null, dev: funnels.dev[f] ?? null },
    auditDrops: auditDrops[f],
    examples: { train: exampleRow('train', f), dev: exampleRow('dev', f) },
    // Per-object coverage for the merged piercing family (208 super arrow,
    // 214 disk), counted from the selected rows' bad-side donor ball.
    ...(f === 'incoming_piercing_vs_our_normal' ? {
      byObject: Object.fromEntries(['train', 'dev'].map((sp) => [sp,
        Object.fromEntries([...new Set(selected[sp][f].map((r) => r.evidence?.B?.ball?.id))].map((id) => [
          String(id), selected[sp][f].filter((r) => r.evidence?.B?.ball?.id === id).length,
        ]))])),
    } : {}),
    // Per-variant coverage for the shared-proof reflecting-strike family.
    ...(f === 'reflect_strike_vs_strong_ball' ? {
      byVariant: Object.fromEntries(['train', 'dev'].map((sp) => [sp, Object.fromEntries(
        [...new Set(pools[f][sp].map((r) => r.variant))].map((v) => [v, {
          pooled: pools[f][sp].filter((r) => r.variant === v).length,
          selected: selected[sp][f].filter((r) => r.variant === v).length,
        }]))])),
    } : {}),
  }])),
  ball_into_ice_column_probe: {
    note: 'Standing breakable columns are listed in state.danger like the field. Each attempt tracks the actual column object through contact on both boards with the simulator contact pipeline (combatMove flight samples, contacts(), meet()): the B board must compute a B1+S1 stop, the A board (same column moved off line) no contact.',
    ...blockerProbe,
  },
  failures: zeroFamilies.length
    ? zeroFamilies.map((f) => `family ${f} kept no ${pools[f].train.length ? 'dev' : 'train'} pairs (pooled train ${pools[f].train.length}, dev ${pools[f].dev.length})`)
    : [],
  integrity: 'ok',
};
writeFileSync(REPORT_OUT, `${JSON.stringify(report, null, 2)}\n`);
console.log(`report -> ${REPORT_OUT}`);
if (blockerProbe.attempted) {
  console.log(`family 6 probe: ${blockerProbe.attempted} attempted moments, column-contact examples: ${blockerProbe.examples.length}`);
}
// The kept-family gate is select_flips.py (rule 8): a family it keeps with no train or dev pairs fails the build
// there, with these funnels; a family listed there as lacking honest pairs is reported, not fatal here.
