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
//  incoming_super_arrow_vs_our_normal
//                                  Henry's super arrow (208) incoming against our
//                                  normal ball: ours stops, the arrow goes on
//                                  (B1+B2, rank piercing > normal). A-side: the
//                                  real foe's real normal ball, which our normal
//                                  ball wipes out (B1+B3). Same-split donors only.
//  our_piercing_vs_breaker         our piercing ball (John's 214 disk, Henry's 208
//                                  arrow) into an incoming breaker (204): ours
//                                  stops, theirs goes on (B1+B2). A-side: the real
//                                  incoming normal ball, which our piercing ball
//                                  goes through (B1+B2). Variant b: our breaker
//                                  (Louis's 204) against Henry's real 208 arrow
//                                  goes on (A) versus Henry's real 204 breaker,
//                                  where both stop (B4 trade).
//  reflect_strike_vs_strong_ball   our plain punch against an incoming ball with
//                                  the foe inside punch reach: a normal ball is
//                                  sent back (B3+B5), a strong ball goes through
//                                  the swing and hits us (M1+B2). The foe is a
//                                  real fighter who owns both ball classes (John,
//                                  Dennis), so both sides show the same foe and
//                                  only the ball differs.
//  ball_into_ice_column            our normal ball into the enemy's standing ice
//                                  column (212, arena.walls with breaks: true)
//                                  stops with it (B1+S1); with the column off our
//                                  line the ball flies on. EXPECTED BLOCKED BY
//                                  DATA: standing columns never reach the student
//                                  ask (semanticState lists only field walls in
//                                  state.danger) and foeObjects never reads
//                                  arena.walls, so the simulator cannot prove the
//                                  meet either. The family is implemented anyway
//                                  so the blocker is proven by the audit probe,
//                                  not asserted: every attempted moment records
//                                  whether the two asks came out identical.
//
// Every pair is built on a real CRAZY moment (runs/<id>/judgements.jsonl arena
// rows, markThrown applied); donors are real balls from same-split moments,
// one use each, never val for train or vice versa; MP affordability keeps a
// full 25-MP margin (training/pair-margins.mjs) so no pair is decided by an MP
// line. Zero kept pairs in a family is a reported failure, never a silent drop.

import { fileURLToPath as repoPath } from 'node:url';
const REPO = repoPath(new URL('../', import.meta.url)).split(String.fromCharCode(92)).join('/').replace(/[/]$/, '');
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { markThrown } from './history.mjs';
import { engineTargets } from './engine-targets.mjs';

const H = new URL('../src', import.meta.url).href;
const { offer, studentPolicy } = await import(`${H}/executor/policies.mjs`);
const { semanticState, doing, unhittable, enemyHitWindow, resetFrameMemory } = await import(`${H}/state/arena.mjs`);
const { setMenuFiltersOff, label } = await import(`${H}/state/options.mjs`);
const { studentCopy, TAUGHT, withoutSaid } = await import(`${H}/state/student.mjs`);
const { isNormalBallMove, ballClassOf } = await import('./paid-cancel.mjs');
const { ballSpent, ticksToMeet } = await import(`${H}/state/enemykit.mjs`);
const { profileFor, framesFor, index } = await import(`${H}/lf2data/tables.mjs`);
const { contactReach } = await import(`${H}/lf2data/frames.mjs`);
const { MP_MARGIN } = await import('./pair-margins.mjs');
const { ICE_TURNS } = await import(`${H}/lf2data/interactions.mjs`);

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
  incoming_super_arrow_vs_our_normal: { train: 48, dev: 8, heldOut: false },
  our_piercing_vs_breaker:         { train: 56, dev: 12, heldOut: false },
  reflect_strike_vs_strong_ball:   { train: 70, dev: 20, heldOut: false },
  ball_into_ice_column:            { train: 20, dev: 8, heldOut: false },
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
    const a = { ...arena, nearest: arena.threats?.[0]?.gap ?? Infinity };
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
  incoming_super_arrow_vs_our_normal: {
    required: ['state.threats[0].name', 'state.danger[0].what'],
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
    rationale: `The foe-swap to Henry (the arrow's real owner) changes state.threats[0].name and state.danger[0].what ("a normal ball" vs "a piercing ball"); other danger rows / own_projectiles etas only when a second ball reorders or its eta shifts with the swapped ball's speed; optional close_in/jump_back enemyReach clauses and punchBallText eta. Zero instruction diffs.`,
  },
  our_piercing_vs_breaker: {
    required: null,
    requiredAny: [['state.threats[0].name', 'state.danger[0].what']],
    allowed: (p, profile, meta) => {
      const swing = profile?.basicAttack ? label(profile.basicAttack) : 'punch';
      const i = /^state\.danger\[(\d+)\]\.(what|arrives_in_ticks)$/.exec(p);
      if (meta?.variant === 'breaker_trade') {
        // Same foe (Henry) both sides; only the incoming ball differs.
        return !!i || p === `options.${swing}`;
      }
      return p === 'state.threats[0].name'
        || !!i
        || /^state\.own_projectiles\[\d+\]\.arrives_in_ticks$/.test(p)
        || p === 'options.close_in'
        || p === 'options.jump_back'
        || p === `options.${swing}`;
    },
    rationale: `Variant piercing_swallowed (default): foe-swap to a breaker thrower changes threats[0].name plus danger[0].what (normal vs breaker), with the movement/punch text those facts drive. Variant breaker_trade: same foe Henry, only danger[0].what (arrow 208 vs palm 204) plus optional eta/punch text.`,
  },
  reflect_strike_vs_strong_ball: {
    required: ['state.danger[0].what'],
    allowed: (p, profile) => {
      const swing = profile?.basicAttack ? label(profile.basicAttack) : 'punch';
      return p === 'state.danger[0].what'
      || p === 'state.danger[0].arrives_in_ticks'
      || p === `options.${swing}`;
    },
    rationale: `Same real foe (John or Dennis, staged inside punch reach) on both sides; only the incoming ball differs, so state.danger[0].what ("a normal ball" vs "a piercing ball that chases"), optional arrives_in_ticks when speeds differ, and the basic-swing eta the menu prints against a normal ball only (legitimate punchBallText, as in reflect). Zero instruction or other option diffs.`,
  },
  ball_into_ice_column: {
    required: ['state.danger[0].what'],
    allowed: (p) => p === 'state.danger[0].what' || p === 'state.danger',
    rationale: `The column's line is the labeled fact; in the full teacher state it would appear in state.danger. Expected to be unprovable: standing breakable columns never reach the student ask (semanticState lists only field walls), so the two asks come out identical and this required path is missing - the audit then proves the blocker instead of the pair.`,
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
const forbiddenEverywhere = new Set([...testRuns]);

const allRunDirs = readdirSync(RUNS_DIR).filter((d) => /^2026-/.test(d) && !forbiddenEverywhere.has(d)).sort().reverse();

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
// train. Bucketed by owning foe and ball class; freshness order: same-fighter
// fresh, then any fresh same-split, then reused same-split (as in
// build-flips-elements.mjs).
const DONORS = {
  normalByFoe: new Map(),   // foe name -> real inbound normal-class balls (incl. ICE_TURNS)
  strongByFoe: new Map(),   // foe name -> real inbound piercing + breaker balls
  arrowByFoe: new Map(),    // foe name -> real inbound 208 super arrows
  breakerByFoe: new Map(),  // foe name -> real inbound 204 breakers
};
const DONOR_CAPS = { normalByFoe: 200, strongByFoe: 200, arrowByFoe: 150, breakerByFoe: 120 };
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

function addDonor(bucket, foeName, rec) {
  let list = DONORS[bucket].get(foeName);
  if (!list) { list = []; DONORS[bucket].set(foeName, list); }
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
        for (const o of [...(a.energy ?? []), ...(a.flying ?? [])]) {
          if (o.group === a.me.team) continue;
          if (!isRealInboundBall(o, t0)) continue;
          const cls = ballClsOf(o);
          if (!cls) continue;
          const rec = {
            run, tick, meName, foeName: t0.name, foeId: t0.id,
            ball: { id: o.id, name: o.name ?? `obj${o.id}`, frame: o.frame, speed: o.speed ?? 0 },
            split, fresh: true,
          };
          donorMined++;
          if (cls === 'normal') addDonor('normalByFoe', t0.name, rec);
          if (cls === 'piercing' || cls === 'breaker') addDonor('strongByFoe', t0.name, rec);
          if (o.id === 208) addDonor('arrowByFoe', t0.name, rec);
          if (o.id === 204) addDonor('breakerByFoe', t0.name, rec);
        }
      }
    }
  }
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
const blockerProbe = { attempted: 0, askIdentical: 0, simContacts: 0, examples: [] };
const sub = (opts, ks) => Object.fromEntries(ks.map((k) => [k, opts[k]]));
let currentMe = null;
const varCounters = { f4: 0 };

for (const info of orderedCatalog) {
  if (splitPoolsFull('train') && splitPoolsFull('dev')) break;
  const split = devRuns.has(info.run) ? 'dev' : 'train';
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
    const faceThreat = { ...a.me, facing: sign };
    const faceMe = { ...t0, facing: -sign };
    // Families 1-4 need a lane with no field walls or breakables; family 6
    // reads the breakables itself.
    const cleanLane = (a.walls ?? []).every((w) => !w.field && !w.breaks);

    // ---- family 6: ball_into_ice_column (expected data-blocked; probe) ----
    if (source === 'arena' && SHOOTERS.normal.has(a.me.name) && myStand && !a.held
        && !unhittable(t0) && (tDoing === 'neutral' || tDoing === 'walking')
        && (a.energy ?? []).length === 0 && (a.flying ?? []).length === 0 && (a.ownEnergy ?? []).length === 0
        && canCollect(split, 'ball_into_ice_column', info.run, tick, 25)) {
      funnel(split, 'ball_into_ice_column', 'entered');
      // Standing breakable column between us and the foe on roughly our line,
      // read straight from arena.walls (the ask's object scan never looks there).
      const w = (a.walls ?? []).find((w2) => w2.breaks && !w2.field && w2.infront
        && (w2.gap ?? 0) < (t0.gap ?? 0) && Math.abs(w2.dz ?? 0) <= (w2.zHalf ?? 20) + 30);
      if (!w) {
        recordDrop('ball_into_ice_column', 'no_column_on_line');
      } else {
        // B: the real column on our line. A: the same real column moved off
        // our line, so our normal ball would fly on. Both sides keep a real
        // logged column; only its lane differs.
        const offZ = (w.zHalf ?? 20) + 50;
        const wA = { ...w, z: w.z + offZ, dz: (w.dz ?? 0) + offZ, zGap: (w.zGap ?? 0) + offZ };
        const swapW = (walls2) => (walls2 ?? []).map((w2) => (w2 === w ? wA : w2));
        const meFace = { ...a.me, facing: sign };
        const arenaA = { ...a, me: meFace, threats: [t0], walls: swapW(a.walls) };
        const arenaB = { ...a, me: meFace, threats: [t0] };
        const A = buildStudentAsk(arenaA, a.me.name);
        const B = buildStudentAsk(arenaB, a.me.name);
        blockerProbe.attempted++;
        const diffAB = computeAskDiff(A, B);
        if (!diffAB.length) blockerProbe.askIdentical++;
        else blockerProbe.examples.push({ run: info.run, tick, diff: diffAB.slice(0, 4) });
        // The simulator cannot see the column either way (its object scan
        // reads only flying, energy and items): no engine proof exists, so the
        // pair cannot be pooled and the blocker is recorded instead.
        const cands = Object.keys(B.options).filter((k) => {
          const m = moveForOptionKey(profile, k);
          return m && ballClassOf(m) === 'normal' && !m.form
            && ((m.mp ?? 0) + MP_MARGIN <= a.me.mp || !!m.allowedWhenShort);
        });
        const outB = engineTargets(arenaB, profile, sub(B.options, cands), []);
        if (Object.keys(outB).length) blockerProbe.simContacts++;
        recordDrop('ball_into_ice_column',
          diffAB.length ? 'blocked:unexpected_ask_diff' : 'blocked:asks_identical_no_sim_contact');
      }
    }

    // ---- family 4: reflect_strike_vs_strong_ball ----
    // Real foe who owns both ball classes (John, Dennis), staged inside punch
    // reach (unchanged between sides); A: his real normal ball, which the punch
    // sends back (B3+B5); B: his real strong ball, which goes through the swing
    // and hits us (M1+B2). me is never an ice shooter: Freeze's fist turns
    // normal balls to ice instead of sending them back, a different family.
    if (source === 'arena' && DUEL_FOES.has(t0.name) && !SHOOTERS.ice.has(a.me.name) && myStand && !a.held
        && t0.onScreen !== false && Math.abs(t0.zGap ?? 99) <= 20 && (t0.gap ?? 999) <= 120
        && !unhittable(t0) && enemyHitWindow(t0).hittableIn === 0
        && (tDoing === 'neutral' || tDoing === 'walking')
        && cleanLane
        && canCollect(split, 'reflect_strike_vs_strong_ball', info.run, tick, 20)) {
      funnel(split, 'reflect_strike_vs_strong_ball', 'entered');
      const pReach = contactReach(profile.basicAttack);
      const pHit = profile.basicAttack?.hitTicks ?? 3;
      // The basic swing's menu key is its label ('punch' for punch-users,
      // 'kick' for kickers): options.mjs keys the basic attack by meleeName.
      const strikeKey = label(profile.basicAttack);
      if (!(pReach > 0)) {
        recordDrop('reflect_strike_vs_strong_ball', 'no_basic_attack_reach');
      } else {
        const varIdx = varCounters.f4++;
        const tGap = Math.max(40, Math.min(pReach - 2, 58)) - (varIdx % 4) * 4;
        const tNear = syncThreat({
          ...t0, x: a.me.x + sign * tGap, dx: sign * tGap, gap: tGap,
          range: Math.hypot(tGap, 0), z: a.me.z, dz: 0, zGap: 0,
          infront: true, aligned: true, facing: -sign, frame: 0, waiting: 0, blink: 0,
        });
        const meFace = { ...a.me, facing: sign };
        const ballSpeed = (d) => ballFrameSpeed({ id: d.ball.id, frame: d.ball.frame, speed: d.ball.speed });
        const key = (d) => `${d.run}/${d.tick}/${d.ball.id}`;
        const usable = (d) => d.split === split && !DONOR_USED.has(key(d)) && ballSpeed(d) >= 8;
        const order = (list) => list
          .filter(usable)
          .sort((p, q) => (p.meName === currentMe ? 0 : 1) - (q.meName === currentMe ? 0 : 1))
          .slice(0, 4);
        const nCands = order(DONORS.normalByFoe.get(t0.name) ?? []);
        const sCands = order(DONORS.strongByFoe.get(t0.name) ?? []);
        if (!nCands.length || !sCands.length) {
          recordDrop('reflect_strike_vs_strong_ball', !nCands.length ? 'no_normal_donor' : 'no_strong_donor');
        } else {
          // One shared distance, taken from the normal ball's speed: both
          // boards show the ball at the same range so only its class differs
          // (dbg-punch recipe: arrives 3-6 ticks after the swing's hit).
          const dist = Math.max(60, Math.round(35 + ballSpeed(nCands[0]) * (3 + pHit + (varIdx % 4))));
          const mkBall = (d) => {
            const bGap = dist;
            return {
              slot: 50 + (varIdx % 7), id: d.ball.id, name: d.ball.name, type: 3, frame: d.ball.frame, hp: 500,
              x: a.me.x + sign * bGap, y: 0, z: a.me.z, dx: sign * bGap, dz: 0, dy: 0,
              gap: bGap, zGap: 0, yGap: 0, range: bGap, side: sign >= 0 ? 'right' : 'left',
              infront: true, aligned: true, group: t0.team ?? 2, energy: true, inFlight: true,
              closing: true, passed: false, hostile: true, speed: d.ball.speed, pace: d.ball.speed, vz: 0,
            };
          };
          let done4 = false;
          outer4:
          for (const dN of nCands) {
            for (const dS of sCands) {
              const bA = mkBall(dN);
              const bB = mkBall(dS);
              // The ball must arrive after the punch lands (answerTicks 2 +
              // hit ticks) so the swing is live on both menus, and the punch
              // must meet it (belt and braces: the formula above aims the ball
              // at the punch box 3-6 ticks after the hit).
              const etaA = ticksToMeet(bA, meFace, -sign);
              const etaB = ticksToMeet(bB, meFace, -sign);
              if (!(etaA >= 2 + pHit) || !(etaB >= 2 + pHit)) {
                recordDrop('reflect_strike_vs_strong_ball', 'ball_arrives_too_early');
                continue;
              }
              const arenaA = { ...a, me: meFace, threats: [tNear], answerTicks: 2, energy: [bA], flying: [bA] };
              const arenaB = { ...a, me: meFace, threats: [tNear], answerTicks: 2, energy: [bB], flying: [bB] };
              const A = buildStudentAsk(arenaA, a.me.name);
              const B = buildStudentAsk(arenaB, a.me.name);
              if (!(strikeKey in A.options) || !(strikeKey in B.options)) {
                recordDrop('reflect_strike_vs_strong_ball', 'strike_not_offered');
                continue;
              }
              const targetA = engineTargets(arenaA, profile, { [strikeKey]: A.options[strikeKey] }, []);
              const targetB = engineTargets(arenaB, profile, { [strikeKey]: B.options[strikeKey] }, []);
              const vA = targetA[strikeKey]?.values;
              const vB = targetB[strikeKey]?.values;
              const aOk = vA?.meet_ours === 'goes_on'
                && ['sent_back', 'sent_back_homes', 'stops', 'turned_sent_back'].includes(vA?.meet_theirs);
              const bOk = vB?.meet_ours === 'no_meeting' && (targetB[strikeKey]?.rules ?? []).includes('M1');
              if (!aOk || !bOk) {
                recordDrop('reflect_strike_vs_strong_ball',
                  !vA?.meet_ours || !vB?.meet_ours ? 'no_meeting_in_sim' : (!aOk ? 'a_punch_not_proven' : 'b_punch_not_proven'));
                continue;
              }
              const whatA = (A.state.danger ?? [])[0]?.what ?? '';
              const whatB = (B.state.danger ?? [])[0]?.what ?? '';
              if (!(whatA.startsWith('a normal ball')) || !(whatB.startsWith('a piercing ball') || whatB.startsWith('a ball-breaker'))) {
                recordDrop('reflect_strike_vs_strong_ball', 'danger_word_mismatch');
                continue;
              }
              const check = auditPair('reflect_strike_vs_strong_ball', A, B, [strikeKey], profile);
              if (check.ok) {
                DONOR_USED.add(key(dN));
                DONOR_USED.add(key(dS));
                done4 = true;
                recordCollected(split, 'reflect_strike_vs_strong_ball', info.run, tick, {
                  family: 'reflect_strike_vs_strong_ball', id, run: info.run, names,
                  verification: 'frame_simulator',
                  evidence: {
                    A: { run: dN.run, tick: dN.tick, foe: t0.name, ball: { id: dN.ball.id, name: dN.ball.name, frame: dN.ball.frame }, meet: vA },
                    B: { run: dS.run, tick: dS.tick, foe: t0.name, ball: { id: dS.ball.id, name: dS.ball.name, frame: dS.ball.frame }, meet: vB },
                  },
                  ruled_out: [strikeKey], bad_side: 'B',
                  why: `The same foe (${t0.name}) staged inside punch reach with ${dN.ball.name} (a normal ball, A) versus ${dS.ball.name} (a strong ball, B), both real balls from same-split moments. The simulator proves the plain swing sends the normal ball back (B3/B5) but the strong ball goes through the swing and hits us (M1/B2).`,
                  A, B, diff: check.diff,
                }, prioBase, { source });
                break outer4;
              }
            }
          }
          if (!done4) recordDrop('reflect_strike_vs_strong_ball', 'no_donor_pair_proved');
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
      const meFace = { ...a.me, facing: Math.sign(t0.x - a.me.x) || 1 };
      const tFaceBase = syncThreat({ ...t0, frame: 0, waiting: 0, infront: true });
      const tFaceSwap = syncThreat(swapFoe
        ? { ...t0, id: idForName(swapFoe), name: swapFoe, frame: 0, waiting: 0, infront: true }
        : { ...t0, frame: 0, waiting: 0, infront: true });
      const arenaBase = { ...a, me: meFace, threats: [tFaceBase], answerTicks: 2 };
      const askBase = buildStudentAsk(arenaBase, a.me.name);
      const cands = candidates(askBase);
      if (!cands.length) { recordDrop(fam, 'no_candidate_options'); return; }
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
          const bB = {
            ...baseBall, id: donor.ball.id, name: donor.ball.name, frame: donor.ball.frame,
            speed: donor.ball.speed, pace: donor.ball.speed, y: (baseBall.y ?? 0) + dy,
          };
          const swapBall = (list) => (list ?? []).map((o) => (o === baseBall ? bB : o));
          const arenaSwap = {
            ...a, me: meFace, threats: [tFaceSwap], answerTicks: 2,
            energy: swapBall(a.energy), flying: swapBall(a.flying), ownEnergy: swapBall(a.ownEnergy),
          };
          const targetSwap = engineTargets(arenaSwap, profile, sub(askBase.options, cands), []);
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
      candidates, proveBase, proveSwap, donorWord, why,
    }) {
      const meFace = { ...a.me, facing: Math.sign(t0.x - a.me.x) || 1 };
      const tFaceBase = syncThreat({ ...t0, frame: 0, waiting: 0, infront: true });
      const tFaceSwap = syncThreat(swapFoe
        ? { ...t0, id: idForName(swapFoe), name: swapFoe, frame: 0, waiting: 0, infront: true }
        : { ...t0, frame: 0, waiting: 0, infront: true });
      const arenaBase = { ...a, me: meFace, threats: [tFaceBase], answerTicks: 2 };
      const askBase = buildStudentAsk(arenaBase, a.me.name);
      const cands = candidates(askBase);
      if (!cands.length) { recordDrop(fam, 'no_candidate_options'); return; }
      const targetBase = engineTargets(arenaBase, profile, sub(askBase.options, cands), []);
      const goodOnBase = cands.filter((k) => proveBase(targetBase[k]?.values));
      if (!goodOnBase.length) {
        recordDrop(fam, targetBase[cands[0]]?.values?.meet_ours ? 'a_collision_not_confirmed' : 'a_no_meeting_in_sim');
        return;
      }
      const sign = meFace.facing;
      for (const donor of donorCands) {
        const vF = ballFrameSpeed({ id: donor.ball.id, frame: donor.ball.frame, speed: donor.ball.speed });
        for (const frac of [0.6, 0.75, 0.45]) {
          const dist = Math.max(60, Math.round(t0.gap * frac));
          for (const dy of SHIFTS) {
            const bB = {
              slot: 50, id: donor.ball.id, name: donor.ball.name, type: 3, frame: donor.ball.frame, hp: 500,
              x: a.me.x + sign * dist, y: dy, z: a.me.z, dx: sign * dist, dz: 0, dy: 0,
              gap: dist, zGap: 0, yGap: 0, range: dist, side: sign >= 0 ? 'right' : 'left',
              infront: true, aligned: true, group: t0.team ?? 2, energy: true, inFlight: true,
              closing: true, passed: false, hostile: true, speed: donor.ball.speed, pace: donor.ball.speed, vz: 0,
            };
            const arenaSwap = {
              ...a, me: meFace, threats: [tFaceSwap], answerTicks: 2,
              energy: [bB], flying: [bB],
            };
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
            const check = auditPair(fam, askBase, askSwap, ruledOut, profile, { variant: 'no_incoming' });
            if (check.ok) {
              DONOR_USED.add(`${donor.run}/${donor.tick}/${donor.ball.id}`);
              recordCollected(split, fam, info.run, tick, {
                family: fam, id, run: info.run, names,
                verification: 'frame_simulator',
                variant: 'no_incoming',
                evidence: {
                  A: { run: info.run, tick, foe: t0.name, ball: null, meet: Object.fromEntries(ruledOut.map((k) => [k, targetBase[k].values])) },
                  B: { run: donor.run, tick: donor.tick, foe: swapFoe ?? t0.name, ball: { id: donor.ball.id, name: donor.ball.name, frame: donor.ball.frame }, y_shift: dy, meet: Object.fromEntries(ruledOut.map((k) => [k, targetSwap[k].values])) },
                },
                ruled_out: ruledOut, bad_side: 'B',
                why: why(donor, dy),
                A: askBase, B: askSwap, diff: check.diff,
              }, prioBase, { source });
              return;
            }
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
      // Real convertible balls can sit closer than 100; the option filter
      // (blast range >= base ball gap) keeps only shots that reach.
      const cand = (cls, ids) => theirs.find((o) => onLineNear(o, 60) && ballClsOf(o) === cls && (!ids || ids.has(o.id))) ?? null;
      const baseConv = cand('normal', ICE_TURNS);
      const baseStrong = cand('piercing') ?? cand('breaker');
      const speedOrdered = (list, base) => (base
        ? [...list].sort((p, q) => Math.abs(p.ball.speed - base.speed) - Math.abs(q.ball.speed - base.speed)).slice(0, 4)
        : []);
      const iceCands = (minGap) => (A) => Object.keys(A.options).filter((k) => {
        const m = moveForOptionKey(profile, k);
        return m && ballClassOf(m) === 'ice' && !m.form
          && ((m.mp ?? 0) + MP_MARGIN <= a.me.mp || !!m.allowedWhenShort)
          && (!m.range || m.range >= minGap);
      });
      const strongWordOf = (d) => (ballClsOf(d) === 'breaker' ? 'a ball-breaker' : 'a piercing ball');
      const aConvert = (v) => v?.meet_ours === 'goes_on' && v?.meet_theirs === 'turned_sent_back';
      const bSwallowed = (v) => v?.meet_ours === 'stops' && v?.meet_theirs === 'goes_on';
      const why1 = (donor, dy) => `Our real ice blast against a real ball at ${Math.round(baseConv?.gap ?? baseStrong?.gap ?? 0)}: a B6-convertible ball turns to ice and flies back while ours goes on (A), a strong ball (${donor.ball.name}) wipes out the blast and flies on (B). Both balls are real same-split moments; the simulator proves each side.${dy ? ` The swapped ball rides ${dy}px off the real ball's height so the lanes meet (x/z gap identical); the rank rule is height-free.` : ''}`;

      if (baseConv) {
        const sameFoeStrong = speedOrdered(DONORS.strongByFoe.get(t0.name) ?? [], baseConv);
        if (sameFoeStrong.length) {
          buildBallSwapPair({
            fam: 'ice_into_strong_ball', split, info, tick, a, t0, profile,
            baseBall: baseConv, donorCands: sameFoeStrong, swapFoe: null, goodBoard: 'base',
            candidates: iceCands(baseConv.gap), proveGood: aConvert, proveBad: bSwallowed,
            baseWord: 'a normal ball', donorWord: strongWordOf, why: why1,
          });
        } else {
          // Foe has no strong ball of his own: swap the foe to a real strong
          // ball's owner for the bad board (landed-family foe-swap pattern).
          const swapOwners = ['John', 'Henry', 'Louis']
            .map((n) => [n, speedOrdered(DONORS.strongByFoe.get(n) ?? [], baseConv)])
            .filter(([, l]) => l.length);
          if (swapOwners.length) {
            buildBallSwapPair({
              fam: 'ice_into_strong_ball', split, info, tick, a, t0, profile,
              baseBall: baseConv, donorCands: swapOwners[0][1], swapFoe: swapOwners[0][0], goodBoard: 'base',
              candidates: iceCands(baseConv.gap), proveGood: aConvert, proveBad: bSwallowed,
              baseWord: 'a normal ball', donorWord: strongWordOf, why: why1,
            });
          } else {
            recordDrop('ice_into_strong_ball', 'no_strong_donor');
          }
        }
      } else if (baseStrong) {
        const strongWord = ballClsOf(baseStrong) === 'breaker' ? 'a ball-breaker' : 'a piercing ball';
        const sameFoeConv = speedOrdered(
          (DONORS.normalByFoe.get(t0.name) ?? []).filter((d) => ICE_TURNS.has(d.ball.id)), baseStrong);
        if (sameFoeConv.length) {
          buildBallSwapPair({
            fam: 'ice_into_strong_ball', split, info, tick, a, t0, profile,
            baseBall: baseStrong, donorCands: sameFoeConv, swapFoe: null, goodBoard: 'swap',
            candidates: iceCands(baseStrong.gap), proveGood: aConvert, proveBad: bSwallowed,
            baseWord: strongWord, donorWord: 'a normal ball', why: why1,
          });
        } else {
          recordDrop('ice_into_strong_ball', 'no_convertible_donor');
        }
      } else if (!theirs.some((o) => onLineNear(o, 60))) {
        // Council family 1, A side "or no incoming ball": no usable on-line
        // ball here at all, so the good board is the bare blast and the bad
        // board transplants a real strong ball (same foe first, else swap the
        // foe to a real strong-ball owner).
        const noInDonors = ((DONORS.strongByFoe.get(t0.name) ?? []).length
          ? DONORS.strongByFoe.get(t0.name)
          : (['John', 'Henry', 'Louis']
            .map((n) => DONORS.strongByFoe.get(n) ?? [])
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
            swapFoe: (DONORS.strongByFoe.get(t0.name) ?? []).some((d) => noInDonors.includes(d)) ? null : noInDonors[0].foeName,
            // No incoming ball on the A board: the simulator's clash report
            // says our blast meets nothing, i.e. it flies on.
            candidates: iceCands(t0.gap), proveBase: (v) => v?.meet_ours === 'no_meeting',
            proveSwap: bSwallowed, donorWord: strongWordOf,
            why: (donor, dy) => `Our real ice blast fires at ${t0.name} with no incoming ball and flies on (A); with ${donor.foeName}'s real strong ball (${donor.ball.name}) from ${donor.run}/${donor.tick} transplanted onto the same line, the blast stops and the ball goes on (B). Both boards are one labeled fact apart: whether a strong ball meets our blast (B1+B2). The simulator proves each side.${dy ? ` The ball rides ${dy}px off our line so the lanes meet (x/z gap identical); the rank rule is height-free.` : ''}`,
          });
        }
      } else {
        recordDrop('ice_into_strong_ball', 'no_base_ball');
      }
    }


    // ---- family 2: incoming_super_arrow_vs_our_normal ----
    // me a normal-ball shooter (never Freeze: his blast is the conversion
    // family). Good board: the real foe's real inbound normal ball, which our
    // normal ball wipes out (B1+B3). Bad board: Henry's real super arrow (208)
    // at the same geometry - our ball is destroyed and the arrow goes on
    // (B1+B2, rank piercing > normal). Henry is the arrow's only owner, so the
    // bad board swaps the foe to Henry.
    if (source === 'arena' && SHOOTERS.normal.has(a.me.name) && t0.name !== 'Henry' && myStand && !a.held
        && !unhittable(t0) && (t0.gap ?? 999) >= 100 && cleanLane
        && canCollect(split, 'incoming_super_arrow_vs_our_normal', info.run, tick, 20)) {
      funnel(split, 'incoming_super_arrow_vs_our_normal', 'entered');
      const theirs = [...(a.energy ?? []), ...(a.flying ?? [])]
        .filter((o) => o.group !== a.me.team && isRealInboundBall(o, t0) && onLine(o) && ballClsOf(o) === 'normal')
        .sort((p, q) => p.gap - q.gap);
      const baseBall = theirs[0] ?? null;
      if (!baseBall) {
        recordDrop('incoming_super_arrow_vs_our_normal', 'no_base_ball');
      } else {
        const arrows = (DONORS.arrowByFoe.get('Henry') ?? [])
          .filter((d) => d.split === split && !DONOR_USED.has(`${d.run}/${d.tick}/${d.ball.id}`))
          .sort((p, q) => Math.abs(p.ball.speed - baseBall.speed) - Math.abs(q.ball.speed - baseBall.speed))
          .slice(0, 4);
        if (!arrows.length) {
          recordDrop('incoming_super_arrow_vs_our_normal', 'no_arrow_donor');
        } else {
          const shotCands = (A) => Object.keys(A.options).filter((k) => {
            const m = moveForOptionKey(profile, k);
            return m && isNormalBallMove(m) && !m.form
              && ((m.mp ?? 0) + MP_MARGIN <= a.me.mp || !!m.allowedWhenShort)
              && (!m.range || m.range >= baseBall.gap);
          });
          buildBallSwapPair({
            fam: 'incoming_super_arrow_vs_our_normal', split, info, tick, a, t0, profile,
            baseBall, donorCands: arrows, swapFoe: 'Henry', goodBoard: 'base',
            candidates: shotCands,
            proveGood: (v) => v?.meet_ours === 'stops' && v?.meet_theirs === 'stops',
            proveBad: (v) => v?.meet_ours === 'stops' && v?.meet_theirs === 'goes_on',
            baseWord: 'a normal ball', donorWord: 'a piercing ball',
            why: (donor, dy) => `A real inbound normal ball from ${t0.name} at ${Math.round(baseBall.gap)}: our normal ball wipes it out (A). Against Henry's real super arrow (208) from ${donor.run}/${donor.tick} at the same geometry, our normal ball is destroyed and the arrow flies on (B). Same-split donors; the simulator proves both boards (B1/B3 vs B1/B2).${dy ? ` The arrow rides ${dy}px off the normal ball's height so the lanes meet (x/z gap identical).` : ''}`,
          });
        }
      }
    }

    // ---- family 3: our_piercing_vs_breaker ----
    // Variant piercing_swallowed: me a piercing-ball shooter (John's 214 disk,
    // Henry's 208 arrow). Good board: the real foe's real inbound normal ball,
    // which our piercing ball goes through (B1+B2, ours wins). Bad board: a
    // breaker thrower's real 204 at the same geometry - our ball stops and the
    // breaker goes on (B1+B2, rank breaker > piercing). Variant
    // breaker_trade: me Louis (breaker shooter), foe Henry. Good board: Henry's
    // real 208 arrow, which our 204 goes through. Bad board: Henry's real 204,
    // where both stop (B4).
    if (source === 'arena' && (SHOOTERS.piercing.has(a.me.name) || SHOOTERS.breaker.has(a.me.name)) && myStand && !a.held
        && !unhittable(t0) && (t0.gap ?? 999) >= 60 && cleanLane
        && canCollect(split, 'our_piercing_vs_breaker', info.run, tick, 20)) {
      funnel(split, 'our_piercing_vs_breaker', 'entered');
      const theirs = [...(a.energy ?? []), ...(a.flying ?? [])]
        .filter((o) => o.group !== a.me.team && isRealInboundBall(o, t0) && onLineNear(o, 60))
        .sort((p, q) => p.gap - q.gap);
      const shotCandsFor = (minRange) => (A) => Object.keys(A.options).filter((k) => {
        const m = moveForOptionKey(profile, k);
        const cls = ballClassOf(m);
        return m && (SHOOTERS.breaker.has(a.me.name) ? cls === 'breaker' : cls === 'piercing') && !m.form
          && ((m.mp ?? 0) + MP_MARGIN <= a.me.mp || !!m.allowedWhenShort)
          && (!m.range || m.range >= minRange);
      });
      const oursGoesOn = (v) => v?.meet_ours === 'goes_on' && v?.meet_theirs === 'stops';
      const bothStop = (v) => v?.meet_ours === 'stops' && v?.meet_theirs === 'stops';
      const oursSwallowed = (v) => v?.meet_ours === 'stops' && v?.meet_theirs === 'goes_on';

      if (SHOOTERS.piercing.has(a.me.name) && t0.name !== 'Henry') {
        const baseBall = theirs.find((o) => ballClsOf(o) === 'normal') ?? null;
        if (!baseBall) {
          recordDrop('our_piercing_vs_breaker', 'no_base_ball');
        } else {
          // Swap the foe to a real breaker owner for the bad board (never the
          // me fighter: Henry vs Henry is a staged mirror).
          const breakerOwners = ['Louis', 'Henry'].filter((n) => n !== a.me.name && n !== t0.name);          const swapOwners = breakerOwners
            .map((n) => [n, (DONORS.breakerByFoe.get(n) ?? [])
              .filter((d) => d.split === split && !DONOR_USED.has(`${d.run}/${d.tick}/${d.ball.id}`))
              .sort((p, q) => Math.abs(p.ball.speed - baseBall.speed) - Math.abs(q.ball.speed - baseBall.speed))
              .slice(0, 4)])
            .filter(([, l]) => l.length);
          if (!swapOwners.length) {
            recordDrop('our_piercing_vs_breaker', 'no_breaker_donor');
          } else {
            buildBallSwapPair({
              fam: 'our_piercing_vs_breaker', split, info, tick, a, t0, profile,
              baseBall, donorCands: swapOwners[0][1], swapFoe: swapOwners[0][0], goodBoard: 'base',
              candidates: shotCandsFor(baseBall.gap),
              proveGood: oursGoesOn, proveBad: oursSwallowed,
              baseWord: 'a normal ball', donorWord: 'a ball-breaker',
              why: (donor, dy) => `A real inbound normal ball from ${t0.name} at ${Math.round(baseBall.gap)}: our piercing ball goes through it and flies on (A). Against ${donor.foeName}'s real ball-breaker (204) from ${donor.run}/${donor.tick} at the same geometry, our ball stops and the breaker flies on (B). Same-split donors; the simulator proves both boards (rank piercing > normal, breaker > piercing).${dy ? ` The breaker rides ${dy}px off the normal ball's height so the lanes meet (x/z gap identical).` : ''}`,
            });
          }
        }
      } else if (SHOOTERS.breaker.has(a.me.name) && t0.name === 'Henry') {        const baseArrow = theirs.find((o) => o.id === 208) ?? null;
        const baseBreaker = theirs.find((o) => o.id === 204) ?? null;
        if (baseArrow) {
          const palms = (DONORS.breakerByFoe.get('Henry') ?? [])
            .filter((d) => d.split === split && !DONOR_USED.has(`${d.run}/${d.tick}/${d.ball.id}`))
            .sort((p, q) => Math.abs(p.ball.speed - baseArrow.speed) - Math.abs(q.ball.speed - baseArrow.speed))
            .slice(0, 4);
          if (!palms.length) {
            recordDrop('our_piercing_vs_breaker', 'no_breaker_donor');
          } else {
            buildBallSwapPair({
              fam: 'our_piercing_vs_breaker', split, info, tick, a, t0, profile,
              baseBall: baseArrow, donorCands: palms, swapFoe: null, goodBoard: 'base',
              variant: 'breaker_trade',
              candidates: shotCandsFor(baseArrow.gap),
              proveGood: oursGoesOn, proveBad: bothStop,
              baseWord: 'a piercing ball', donorWord: 'a ball-breaker',
              why: (donor, dy) => `Henry's real super arrow (208) at ${Math.round(baseArrow.gap)}: our ball-breaker goes through it and flies on (A). Against Henry's real ball-breaker (204) from ${donor.run}/${donor.tick} at the same geometry, both balls stop (B, a B4 trade). Same foe, same-split donors; the simulator proves both boards.${dy ? ` The palm rides ${dy}px off the arrow's height so the lanes meet (x/z gap identical).` : ''}`,
            });
          }
        } else if (baseBreaker) {
          const arrows = (DONORS.arrowByFoe.get('Henry') ?? [])
            .filter((d) => d.split === split && !DONOR_USED.has(`${d.run}/${d.tick}/${d.ball.id}`))
            .sort((p, q) => Math.abs(p.ball.speed - baseBreaker.speed) - Math.abs(q.ball.speed - baseBreaker.speed))
            .slice(0, 4);
          if (!arrows.length) {
            recordDrop('our_piercing_vs_breaker', 'no_arrow_donor');
          } else {
            buildBallSwapPair({
              fam: 'our_piercing_vs_breaker', split, info, tick, a, t0, profile,
              baseBall: baseBreaker, donorCands: arrows, swapFoe: null, goodBoard: 'swap',
              variant: 'breaker_trade',
              candidates: shotCandsFor(baseBreaker.gap),
              proveGood: oursGoesOn, proveBad: bothStop,
              baseWord: 'a ball-breaker', donorWord: 'a piercing ball',
              why: (donor, dy) => `Henry's real ball-breaker (204) at ${Math.round(baseBreaker.gap)}: our ball-breaker stops with it, a B4 trade (B). Against Henry's real super arrow (208) from ${donor.run}/${donor.tick} at the same geometry, our breaker goes through it and flies on (A). Same foe, same-split donors; the simulator proves both boards.${dy ? ` The arrow rides ${dy}px off the palm's height so the lanes meet (x/z gap identical).` : ''}`,
            });
          }
        } else {
          recordDrop('our_piercing_vs_breaker', 'no_base_ball');
        }
      } else {
        recordDrop('our_piercing_vs_breaker', 'no_base_ball');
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
  for (const f of FAMILIES) selected[split][f] = selectDiverse(pools[f][split], TARGETS[f][split]);
}

// ---------- integrity checks (exit 1 on failure; bad data is never written) ----------
const failures = [];
{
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
  }])),
  ball_into_ice_column_blocker: {
    note: 'Standing breakable columns never reach the student ask (semanticState lists only field walls in state.danger) and the simulator object scan never reads arena.walls, so no pair in this family can be proved. The probe below is the proof, not an assertion.',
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
  console.log(`family 6 blocker probe: ${blockerProbe.askIdentical}/${blockerProbe.attempted} attempted moments produced identical A/B asks, ${blockerProbe.simContacts} simulator contacts seen`);
}
if (zeroFamilies.length) process.exitCode = 1;
