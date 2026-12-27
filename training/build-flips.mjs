import { drawnStop } from './stop-draw.mjs';
import { fileURLToPath as repoPath } from 'node:url';
const REPO = repoPath(new URL('../', import.meta.url)).split(String.fromCharCode(92)).join('/').replace(/[/]$/, '');
// flip_up_edge and thrown_fall are built from real moments by build-flips-falls.mjs (12-12); this builder's older
// shifted-board paths for them stay off so the two never double up in flips-*-all.jsonl.
const BUILT_ELSEWHERE = new Set(['flip_up_edge', 'thrown_fall']);
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { savedArena } from './history.mjs';
import { boardRefs } from './flip-partners.mjs';

const H = new URL('../src', import.meta.url).href;
const { offer, studentPolicy } = await import(`${H}/executor/policies.mjs`);
const { semanticState, doing, unhittable, resetFrameMemory, enemyHitWindow } = await import(`${H}/state/arena.mjs`);
const { setMenuFiltersOff, label, canFlip, landsIn, holdGripProgress } = await import(`${H}/state/options.mjs`);
const { studentCopy, TAUGHT, withoutSaid } = await import(`${H}/state/student.mjs`);
const { isBallShotMove } = await import('./paid-cancel.mjs');
const { ballSpent } = await import(`${H}/state/enemykit.mjs`);
const { incoming, inboundWeapon } = await import(`${H}/executor/reflex.mjs`);
const { profileFor, framesFor, headerFor, index } = await import(`${H}/lf2data/tables.mjs`);
const { takesCombo, contactReach, nextHit, ticksToEnd, BODY_HALF } = await import(`${H}/lf2data/frames.mjs`);
import { combatMove, sampleOf, contacts } from './engine-targets.mjs';
import { HP_MARGIN, marginOk, marginReceipt } from './pair-margins.mjs';
import { keptOut, runOrder } from './kept-out.mjs';
const { BOT, LINE_Z } = await import(`${H}/state/bot.mjs`);

const RUNS_DIR = `${REPO}/runs`;
const SPLIT_PATH = process.argv.includes('--split') ? process.argv[process.argv.indexOf('--split') + 1] : null;
const SPLIT = SPLIT_PATH && JSON.parse(readFileSync(SPLIT_PATH, 'utf8'));
const HAS_SPLIT = !!SPLIT;
const OUT_DIR = process.env.FLIPS_OUT || process.env.BUILD_DIR || `${REPO}/training/data-t5`;
const TRAIN_OUT = `${OUT_DIR}/flips-train.jsonl`;
const DEV_OUT = `${OUT_DIR}/flips-dev.jsonl`;
const TRAIN_CUTOFF = '2026-11-22';
const MAX_PER_RUN = 5;

const TARGETS = {
  our_guard_broken:      { train: 500, dev: 60 },
  energy_shield_forming: { train: 500, dev: 60 },
  falling_enemy_weak:    { train: 300, dev: 40 },
  falling_enemy_late:    { train: 200, dev: 40 },
  lying_filter_off:      { train: 300, dev: 60 },
  room_no_room:          { train: 200, dev: 40 },
  flip_up_edge:          { train: 200, dev: 40 },
  ground_fire:           { train: 300, dev: 40 },
  enemy_guard_worn:      { train: 500, dev: 60 },
  sonata_lift:           { train: HAS_SPLIT ? 200 : 0, dev: 60 },
  // 60, not 200: one move of one fighter, next to 264 MP-price pairs for all ten (12-25).
  louis_armour_hp:       { train: HAS_SPLIT ? 60 : 0, dev: 60 },
  ...(HAS_SPLIT && { thrown_fall: { train: 200, dev: 40 } }),
  juggle_weak_hit:       { train: 300, dev: 60 },
  hold_fifth_punch:       { train: 150, dev: 30 },
};
const FAMILIES = Object.keys(TARGETS);

let rngState = 42042;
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

function bdefendOfObject(id, frame = null) {
  const frames = framesFor(id) ?? {};
  const from = frame != null && frames[frame] ? frame : null;
  const hits = (f) => Math.max(0, ...(f?.itr ?? []).filter((i) => i.kind === 0).map((i) => i.bdefend ?? 0));
  let most = 0;
  if (from == null) {
    for (const f of Object.values(frames)) most = Math.max(most, hits(f));
  } else {
    for (let k = from, seen = new Set(); frames[k] && !seen.has(k); k = Math.abs(frames[k].next)) {
      seen.add(k);
      most = Math.max(most, hits(frames[k]));
    }
  }
  return most || 16;
}

function moveForOptionKey(profile, key) {
  if (!profile) return null;
  if (key === 'rush_attack' || key === 'shoot') return profile.basicAttack ?? null;
  if (key.startsWith('special_')) {
    return (profile.moves ?? []).find((m) => m.category === 'special' && `special_${label(m)}` === key) ?? null;
  }
  return (profile.moves ?? []).find((m) => m.category !== 'special' && !m.needsWeapon && label(m) === key) ?? null;
}

function isAttackKey(profile, key) {
  if (['punch', 'shoot', 'run_attack', 'dash_attack', 'super_punch', 'jump_attack'].includes(key)) return true;
  if (!key.startsWith('special_')) return false;
  const m = moveForOptionKey(profile, key);
  if (!m || m.needsWeapon) return false;
  return m.kind === 'melee' || m.kind === 'ranged';
}

// Falling-body frames with a body box (LEDGER "Hitting a falling body":
// 180-183 and 186-189 have one; 184-185, 190-191 and lying 230-231 do not).
const FALL_BOX_FRAMES = new Set([180, 181, 182, 183, 186, 187, 188, 189]);

// Chair 12-12 D7: threshold sides use HP values the game actually produced for
// that fighter in the base moment's own run (same run => same split, zero leak
// surface), each with a run/tick receipt. Base value preferred when it clears.
function observedRunVals(frames) {
  const byName = new Map();
  for (const { tick, arena } of frames) {
    const me = arena?.me;
    if (me?.name && Number.isFinite(me.hp) && Number.isFinite(me.mp)) {
      if (!byName.has(me.name)) byName.set(me.name, []);
      byName.get(me.name).push({ tick, hp: me.hp, mp: me.mp });
    }
  }
  return byName;
}

// Every hit of the move, from the game data (not just the samples that
// overlap one body at one gap): kind 10/11 never counts, and every injuring
// hit must carry fall 40 or less. This is what "weak" means in the family
// name; checking only contacting samples lets a mixed move (e.g. Woody's
// special_turning_kick, whose hits carry fall 70) pass when merely its weak
// boxes overlap.
// Juggle facts per move from the game data (mirrors Fact School's
// juggle_moves, which reads the same fields): every hit's fall, the
// strongest hit (maxFall), lift boxes (kind 10/11 hit regardless) and burn
// effects (2/20/21/22 ignore the fall gate, H1/R1). A move is weak only when
// every injuring hit carries fall 40 or less with no lift, no fire and no
// cold (cold effects 3/30 freeze instead of passing through, engine rule).
// ALJM charges the current grip tick before accepting Attack. If Attack is
// pressed on that tick, q3 has already counted the punch entry's first pose
// tick by the next snapshot. At the next grip, even an immediate throw needs
// one more idle-grip charge. Bound the injury frame's possible hitstop.
function gripBranches({ me, threats: [foe], answerTicks }) {
  if (!Number.isFinite(me.holdTimer) || !Number.isFinite(answerTicks)) return null;
  const frames = framesFor(me.id);
  const toGrip = holdGripProgress(frames, me.frame, me.waiting);
  if (!toGrip) return null;
  const punchEntry = Math.abs(toGrip.grip.aaction);
  const throwEntry = Math.abs(toGrip.grip.taction);
  const punch = holdGripProgress(frames, punchEntry, 1);
  const cpointAfter = (entry) => frames?.[frames?.[entry]?.next]?.cpoint?.find((c) => c.kind === 1);
  const punchDamage = cpointAfter(punchEntry)?.injury;
  const throwDamage = cpointAfter(throwEntry)?.throwinjury;
  if (!punch || !(punchDamage > 0) || !(throwDamage > punchDamage) || foe.hp < punchDamage + HP_MARGIN) return null;
  const idle = -toGrip.grip.decrease;
  const delay = Math.max(1, Math.ceil(answerTicks));
  const remaining = me.holdTimer - toGrip.cost;
  const earliest = remaining - idle * (1 + Math.max(0, delay - 1 - toGrip.ticks - toGrip.hitstopTicks));
  const latest = remaining - toGrip.hitstopCost - idle * (1 + Math.max(0, delay - 1 - toGrip.ticks));
  return {
    frame: me.frame, waiting: me.waiting, timer: me.holdTimer, keysDelay: delay, punches: me.holdPunches,
    remainingGripTicks: toGrip.ticks, idleCost: idle, punchDamage, throwDamage,
    throwNow: [latest, earliest],
    throwAfterPunch: [latest - punch.cost - punch.hitstopCost - idle, earliest - punch.cost - idle],
  };
}
function juggleMoveInfo(profile, key, meId) {
  const m = moveForOptionKey(profile, key);
  if (!m || m.needsWeapon || m.shield) return null;
  if (!(m.kind === 'melee' || m.kind === 'ranged')) return null;
  const frames = framesFor(meId);
  if (!frames || !Number.isFinite(m.entry) || !frames[m.entry]) return null;
  const falls = [];
  let hasLift = false, hasFire = false, hasCold = false;
  const seen = new Set();
  const queue = [m.entry];
  while (queue.length && seen.size < 120) {
    const at = queue.shift();
    const fr = frames[at];
    if (!fr || seen.has(at) || at <= 0 || at >= 999) continue;
    seen.add(at);
    for (const hit of fr.itr ?? []) {
      if (!((hit.injury ?? 0) > 0)) continue;
      falls.push(hit.fall ?? 20);
      if (hit.kind === 10 || hit.kind === 11) hasLift = true;
      if ([2, 20, 21, 22].includes(hit.effect)) hasFire = true;
      if (hit.effect === 3 || hit.effect === 30) hasCold = true;
    }
    queue.push(fr.next, ...Object.values(fr.transitions ?? {}));
  }
  if (m.kind === 'ranged') {
    // A ranged move's hits fly on the spawned ball: resolve falls from the
    // ball's own flying frames (state 3000/3005/3006), mirroring Fact School's
    // spawnedFalls. Unresolvable spawns leave the move unmodelled.
    for (const sid of m.spawns ?? []) {
      const bf = framesFor(sid);
      if (!bf) return null;
      let saw = false;
      for (const fr of Object.values(bf)) {
        if (![3000, 3005, 3006].includes(fr?.state)) continue;
        for (const hit of fr.itr ?? []) {
          if (!((hit.injury ?? 0) > 0)) continue;
          saw = true;
          falls.push(hit.fall ?? 20);
          if (hit.kind === 10 || hit.kind === 11) hasLift = true;
          if ([2, 20, 21, 22].includes(hit.effect)) hasFire = true;
          if (hit.effect === 3 || hit.effect === 30) hasCold = true;
        }
      }
      if (!saw) return null;
    }
  }
  if (!falls.length) return null;
  if ((m.spawns ?? []).some((id) => id === 210 || id === 211)) hasFire = true;
  if (m.name === 'inferno') hasFire = true;
  return { falls, maxFall: Math.max(...falls), hasLift, hasFire, hasCold };
}
function moveHitsWeak(profile, key, meId) {
  const m = moveForOptionKey(profile, key);
  if (!m || m.needsWeapon) return false;
  if (!(m.kind === 'melee' || m.kind === 'ranged')) return false;
  const frames = framesFor(meId);
  if (!frames || !Number.isFinite(m.entry) || !frames[m.entry]) return false;
  const seen = new Set();
  const queue = [m.entry];
  let found = false;
  while (queue.length && seen.size < 120) {
    const at = queue.shift();
    const fr = frames[at];
    if (!fr || seen.has(at) || at <= 0 || at >= 999) continue;
    seen.add(at);
    for (const hit of fr.itr ?? []) {
      if (!((hit.injury ?? 0) > 0)) continue;
      found = true;
      if (hit.kind === 10 || hit.kind === 11) return false;
      if ((hit.fall ?? 20) > 40) return false;
    }
    queue.push(fr.next, ...Object.values(fr.transitions ?? {}));
  }
  return found;
}

function buildStudentAsk(arena, character, { filtersOff = [] } = {}) {
  setMenuFiltersOff(filtersOff);
  try {
    const profile = profileFor(character);
    resetFrameMemory();
    const a = { ...drawnStop(arena), nearest: arena.threats?.[0]?.gap ?? Infinity };
    const rawOptions = offer(a, profile);
    const policy = studentPolicy({ model: 'flips', audience: 'cloud', readyInMs: () => 0 }, profile);
    const questions = policy.questions(rawOptions, a);
    const teacherState = semanticState({ arena: a, profile });
    const copy = studentCopy({ state: teacherState, questions: { action: questions.action }, arena: a });
    return {
      state: copy.state,
      instructions: copy.questions.action.instructions,
      options: copy.questions.action.criteria,
    };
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

const AUDIT_SPEC = {
  our_guard_broken: {
    required: ['state.me.guard_state', 'state.me.stance'],
    allowed: (p) => p === 'state.me.guard_state' || p === 'state.me.stance' || p === 'state.me.pose_ticks_left',
    rationale: 'state.me.guard_state (none -> broken, intended fact), state.me.stance (standing -> broken_guard, direct mapping of doing(me) in semanticState) and state.me.pose_ticks_left (the broken pose\'s remaining ticks). Zero instruction or option text diffs.',
  },
  energy_shield_forming: {
    required: ['state.threats[0].doing', 'state.threats[0].move', 'state.threats[0].takes_effect_in'],
    allowed: (p) => (
      p === 'state.threats[0].doing'
      || p === 'state.threats[0].move'
      || p === 'state.threats[0].takes_effect_in'
      || p === 'options.rush_attack'
      || p === 'options.run_attack'
    ),
    rationale: 'threats[0].doing/move/takes_effect_in (intended John frame-274 cast fact); options.rush_attack and options.run_attack (legitimate timing/doing note from options.mjs when enemy leaves FREE_DOING; never on any ball special or instructions).',
  },
  falling_enemy_weak: {
    required: ['state.threats[0].doing'],
    allowed: (p, profile) => {
      if (p === 'state.threats[0].doing' || p === 'state.threats[0].lands_in_ticks'
          || p === 'state.threats[0].armour') return true;
      if (!p.startsWith('options.')) return false;
      if (p === 'options.close_distance') return true;
      const m = moveForOptionKey(profile, p.slice('options.'.length));
      return !!m && (m.kind === 'melee' || m.kind === 'ranged');
    },
    rationale: 'state.threats[0].doing ("standing" vs "falling"), lands_in_ticks (falling only) and armour (Louis foe-state prose), plus the per-attack fall facts and the falling-foe clause of the walk-in text. Menus are live on both sides; which strikes connect is proven by the frame simulator.',
  },
  juggle_weak_hit: {
    required: ['state.threats[0].doing'],
    allowed: (p, profile) => {
      if (p === 'state.threats[0].doing' || p === 'state.threats[0].lands_in_ticks'
          || p === 'state.threats[0].armour') return true;
      if (!p.startsWith('options.')) return false;
      if (p === 'options.close_distance') return true;
      const m = moveForOptionKey(profile, p.slice('options.'.length));
      return !!m && (m.kind === 'melee' || m.kind === 'ranged');
    },
    rationale: 'Same shape as falling_enemy_weak (standing vs falling, per-attack fall facts), plus the named still-landing moves: every ruled-out move is all-fall-40-or-less with no lift and no fire, proven per hit by the simulator within the physics landing window.',
  },
  hold_fifth_punch: {
    required: ['state.me.punches_this_hold', 'state.me.hold_timer_at_grip'],
    allowed: (p) => /^state\.(me\.(punches_this_hold|hold_timer_at_grip|hp|mp|guard_meter|keys_in_ticks|room_behind)|threats\[0\]\.(hp|mp|distance|line_gap|lands_in_ticks))$/.test(p),
    rationale: 'Two saved asks in the same hold. The remaining timer and catching frame prove the next punch leaves time to throw on A and forfeits the throw on B. Real position and HP/MP can shift during the intervening punch.',
  },
  falling_enemy_late: {
    required: ['state.threats[0].doing', 'state.threats[0].distance'],
    allowed: (p, profile) => {
      if (p === 'state.threats[0].doing' || p === 'state.threats[0].distance'
          || p === 'state.threats[0].lands_in_ticks' || p === 'state.threats[0].armour'
          || p === 'state.danger') return true;
      if (!p.startsWith('options.')) return false;
      // Gap- and doing-dependent movement prose differs by design (A and B
      // are 60+ apart, both past the walk-in gates): run_in/close_in are
      // offered on both sides, close_distance/jump_back carry the foe-state
      // clause. Everything else must be an attack fact.
      if (['run_in', 'close_in', 'close_distance', 'jump_back'].includes(p.slice('options.'.length))) return true;
      const m = moveForOptionKey(profile, p.slice('options.'.length));
      return !!m && (m.kind === 'melee' || m.kind === 'ranged');
    },
    rationale: 'A is the same foe standing at gap 170 (the strike connects); B is the real falling arc pushed 60-220 farther, so the same strong hit cannot get there before he lands. doing/distance/lands_in_ticks carry the contrast; walk-in and retreat prose follows the gap. Both sides are proven by the frame simulator.',
  },
  lying_filter_off: {
    required: ['state.threats[0].doing'],
    allowed: (p, profile) => {
      if (p.startsWith('state.threats[0].')) return true;
      if (p === 'instructions') return true;
      if (p.startsWith('state.own_projectiles')) return true;
      if (!p.startsWith('options.')) return false;
      // Keys are proven equal above; the text is menu prose reacting to the
      // standing-vs-down fact (per-attack down notes, retreat clauses).
      return true;
    },
    rationale: 'A is the same foe standing (frame 0, live menu: the attacks are offered and connect); B is the real lying moment with the lying hide off so the same attacks are offered but the body is gone. state.threats[0].* carries the standing-vs-down fact, instructions the helpless line, options only menu prose. Both sides share option names (the trainer encodes B with A names), and contact per side is proven by the frame simulator.',
  },
  room_no_room: {
    required: ['state.me.room_behind'],
    allowed: (p) => (
      p === 'state.me.room_behind'
      || p === 'options.run_out'
    ),
    rationale: 'Same fighters at matched gaps, mid-stage vs backed against the edge, both with the room hide off. Only the nearer-edge field and the run_out retreat text may differ. jump_back is not ruled out: it leaves the ground, so its edge failure needs a full (x,y,t) trajectory proof against strike heights that this family does not do.',
  },
  flip_up_edge: {
    required: ['state.me.room_behind'],
    allowed: (p) => p === 'state.me.room_behind' || p === 'options.flip_up',
    rationale: 'Same real falling moment, ours mid-stage vs near the edge. Only the nearer-edge field and the flip landing text may differ.',
  },
  ground_fire: {
    required: ['state.danger'],
    allowed: (p) => p === 'state.danger',
    rationale: 'state.danger only (exact addition of { what: "enemy\'s ground fire", under_you: true } from groundFireUnder(arena)). Zero instruction or option text diffs.',
  },
  enemy_guard_worn: {
    required: ['state.threats[0].guard_meter'],
    allowed: (p) => p === 'state.threats[0].guard_meter',
    rationale: 'state.threats[0].guard_meter only (low guard vs worn guard). Zero instruction or option text diffs.',
  },
  sonata_lift: {
    required: ['state.me.lifted_by'],
    allowed: (p) => p === 'state.me.lifted_by',
    rationale: 'state.me.lifted_by only (absent vs "Henry\'s sonata of the death"). Zero instruction or option text diffs.',
  },
  louis_armour_hp: {
    required: ['state.me.hp'],
    allowed: (p) => p === 'state.me.hp',
    rationale: 'state.me.hp only (HP >= 150 vs HP < 150). Zero instruction or option text diffs.',
  },
  thrown_fall: {
    required: ['state.me.thrown'],
    allowed: (p) => p === 'state.me.thrown',
    rationale: 'state.me.thrown only (absent vs true). Zero instruction or option text diffs.',
  },
};

const auditDrops = Object.fromEntries(FAMILIES.map((f) => [f, { dropped: 0, reasons: {} }]));
const recordDrop = (fam, reason) => {
  auditDrops[fam].dropped++;
  auditDrops[fam].reasons[reason] = (auditDrops[fam].reasons[reason] ?? 0) + 1;
  // Criterion 7 (12-11): per-family-per-split funnel. currentSplit is set at
  // the top of the per-tick loop; every recordDrop call site runs under it.
  if (currentSplit) {
    const f = (funnels[currentSplit][fam] ??= { entered: 0, considered: 0, pooled: 0, drops: {} });
    f.drops[reason] = (f.drops[reason] ?? 0) + 1;
  }
};
// Per family and split, the count left after each stage: entered (family
// block evaluated), considered (passed the caps), drops (each filter and
// engine/simulator check that removed a candidate, by reason), pooled
// (collected into the pool), kept (survived selectDiverse, filled at report
// time). select_flips.py copies these into flip-families.json.
const funnels = { train: {}, dev: {} };
const funnel = (split, fam, stage) => {
  const f = (funnels[split][fam] ??= { entered: 0, considered: 0, pooled: 0, drops: {} });
  f[stage] = (f[stage] ?? 0) + 1;
};
let currentSplit = null;

function auditPair(fam, A, B, ruledOut, profile) {
  const keysA = Object.keys(A.options);
  const keysB = Object.keys(B.options);
  // Filter-off rows: A is the same foe standing (live menu), B the real
  // lying moment with the hide off. Both sides must offer the same menu:
  // the trainer encodes both sides with side A's option names and drops the
  // pair unless B has the same names and every ruled_out name is among them.
  if (fam === 'lying_filter_off') {
    if (keysA.length !== keysB.length || !keysA.every((k) => k in B.options)) {
      recordDrop(fam, 'option_key_mismatch');
      return { ok: false };
    }
    if (!ruledOut.length || !ruledOut.every((k) => k in A.options && k in B.options)) {
      recordDrop(fam, 'ruled_out_missing_from_menu');
      return { ok: false };
    }
    if (ruledOut.length >= keysA.length) {
      recordDrop(fam, 'no_keep_options_left');
      return { ok: false };
    }
    const diff = computeAskDiff(A, B);
    const spec = AUDIT_SPEC[fam];
    const missing = spec.required.filter((p) => !diff.includes(p));
    const extra = diff.filter((p) => !spec.allowed(p, profile));
    if (missing.length || extra.length) {
      recordDrop(fam, `diff_audit(missing:${missing.join(',')}|extra:${extra.join(',')})`);
      return { ok: false };
    }
    return { ok: true, diff };
  }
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
  if (fam === 'ground_fire') {
    const dA = A.state.danger ?? [];
    const dB = B.state.danger ?? [];
    const last = dB.at(-1);
    if (dB.length !== dA.length + 1
        || JSON.stringify(dB.slice(0, -1)) !== JSON.stringify(dA)
        || last?.what !== "enemy's ground fire" || last?.under_you !== true) {
      recordDrop(fam, 'ground_fire_danger_mismatch');
      return { ok: false };
    }
  }
  const diff = computeAskDiff(A, B);
  const spec = AUDIT_SPEC[fam];
  const missing = spec.required.filter((p) => !diff.includes(p));
  const extra = diff.filter((p) => !spec.allowed(p, profile));
  if (missing.length || extra.length) {
    recordDrop(fam, `diff_audit(missing:${missing.join(',')}|extra:${extra.join(',')})`);
    return { ok: false };
  }
  return { ok: true, diff };
}

// The retired counterfactual test's 129 games are released to train (owner 12-19,
// L25); their moments are no longer held out, so no scan or integrity check
// references the retired test list any more.
const allRunDirs = runOrder(readdirSync(RUNS_DIR).filter((d) => /^2026-/.test(d)));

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
    try { text = readFileSync(jf, 'utf8'); } catch { text = ''; }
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
      }
      break;
    }
  }

  if (!hasArena) {
    if (!existsSync(tf)) return null;
    if (d < '2026-10-18T14-55-34' && !hasJmp) return null;
    let text;
    try { text = readFileSync(tf, 'utf8').slice(0, 32768); } catch { return null; }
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
  return { run: d, me, foe, assignedMe, assignedFoe, isMirrorRun, source, stageWidth, preCutoff: d < TRAIN_CUTOFF };
}

const catalog = [];
for (const d of allRunDirs) {
  const info = peekRun(d);
  if (info) catalog.push(info);
}

const devRuns = new Set();
const trainRuns = new Set();

function assignToDev(pred, count, { leaveForTrain = true } = {}) {
  const cands = catalog.filter((r) => !devRuns.has(r.run) && !trainRuns.has(r.run) && pred(r));
  const srcRank = (s) => (s === 'arena' ? 0 : s === 'ticks_full' ? 1 : 2);
  cands.sort((a, b) => srcRank(a.source) - srcRank(b.source) || b.run.localeCompare(a.run));
  const totalByMatchup = new Map();
  for (const r of cands) {
    const m = `${r.me}_vs_${r.foe}`;
    totalByMatchup.set(m, (totalByMatchup.get(m) ?? 0) + 1);
  }
  const pickedMatchups = new Map();
  let added = 0;
  for (let cap = 1; added < count && cap <= 20; cap++) {
    for (const r of cands) {
      if (added >= count) break;
      if (devRuns.has(r.run)) continue;
      const m = `${r.me}_vs_${r.foe}`;
      const have = pickedMatchups.get(m) ?? 0;
      const tot = totalByMatchup.get(m) ?? 0;
      if (leaveForTrain && tot >= 2 && have >= Math.max(1, Math.floor(tot / 2)) && cap <= 3) continue;
      if (leaveForTrain && tot === 1 && cap === 1) continue;
      if (have >= cap) continue;
      devRuns.add(r.run);
      pickedMatchups.set(m, have + 1);
      added++;
    }
  }
}

for (const r of catalog) {
  if (!r.preCutoff) devRuns.add(r.run);
}
for (const r of catalog) {
  if (r.foe === 'Henry') devRuns.add(r.run);
}
for (const r of catalog) {
  if (r.me === 'Louis' && r.foe !== 'John' && r.foe !== 'Firen') devRuns.add(r.run);
}
const louisInDev = () => catalog.filter((r) => devRuns.has(r.run) && r.me === 'Louis').length;
if (louisInDev() < 20) {
  assignToDev((r) => r.me === 'Louis', 20 - louisInDev(), { leaveForTrain: true });
}
const johnInDev = () => catalog.filter((r) => devRuns.has(r.run) && r.foe === 'John' && r.me !== 'Rudolf').length;
if (johnInDev() < 16) {
  assignToDev((r) => r.foe === 'John' && r.me !== 'Rudolf', 16 - johnInDev(), { leaveForTrain: true });
}
const firenInDev = () => catalog.filter((r) => devRuns.has(r.run) && r.foe === 'Firen').length;
if (firenInDev() < 14) {
  assignToDev((r) => r.foe === 'Firen', 14 - firenInDev(), { leaveForTrain: true });
}
assignToDev((r) => r.source === 'arena' && r.foe !== 'John' && r.foe !== 'Firen', 35, { leaveForTrain: true });

for (const r of catalog) {
  if (!devRuns.has(r.run) && r.preCutoff) trainRuns.add(r.run);
}
if (HAS_SPLIT) {
  const val = new Set(SPLIT.val); devRuns.clear(); trainRuns.clear();
  const sealed = keptOut(SPLIT);
  for (const r of catalog) if (!sealed.has(r.run)) (val.has(r.run) ? devRuns : trainRuns).add(r.run);
}

function loadArenas(info) {
  const { run, me: meChar, source, stageWidth } = info;
  const out = [];
  if (source === 'arena') {
    const jf = `${RUNS_DIR}/${run}/judgements.jsonl`;
    let text; try { text = readFileSync(jf, 'utf8'); } catch { return out; }
    for (const l of text.split('\n')) {
      if (!l) continue;
      let j; try { j = JSON.parse(l); } catch { continue; }
      const a = savedArena(run, j.arena, j.tick);
      const t0 = a?.threats?.[0];
      if (!a?.me || !t0 || !a.me.name || !t0.name) continue;
      if (!TAUGHT.has(a.me.name) || !TAUGHT.has(t0.name)) continue;
      if ((a.threats?.length ?? 0) !== 1) continue;
      if ((a.me.hp ?? 0) <= 0 || (t0.hp ?? 0) <= 0) continue;
      out.push({ tick: j.tick, arena: a, source: 'arena', action: typeof j.action === 'string' ? j.action : null });
    }
    return out;
  }

  let jmpByTick = null;
  if (source === 'ticks_jmp') {
    jmpByTick = new Map();
    const jf = `${RUNS_DIR}/${run}/judgements.jsonl`;
    if (existsSync(jf)) {
      for (const l of readFileSync(jf, 'utf8').split('\n')) {
        if (!l) continue;
        let j; try { j = JSON.parse(l); } catch { continue; }
        const mpStr = j.state?.threats?.[0]?.mp;
        const m = typeof mpStr === 'string' && /^(\d+) of /.exec(mpStr);
        if (m && j.tick != null) jmpByTick.set(j.tick, Number(m[1]));
      }
    }
  }

  const tf = `${RUNS_DIR}/${run}/ticks.jsonl`;
  let text; try { text = readFileSync(tf, 'utf8'); } catch { return out; }
  const meId = idForName(meChar);
  if (meId == null) return out;
  const lines = text.split('\n');
  const jmpTicks = jmpByTick ? [...jmpByTick.keys()].sort((a, b) => a - b) : null;
  const nearestJmp = (tk) => {
    if (!jmpTicks || !jmpTicks.length) return undefined;
    let lo = 0, hi = jmpTicks.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (jmpTicks[mid] < tk) lo = mid + 1; else hi = mid;
    }
    let best = jmpTicks[lo];
    if (lo > 0 && Math.abs(jmpTicks[lo - 1] - tk) < Math.abs(best - tk)) best = jmpTicks[lo - 1];
    return Math.abs(best - tk) <= 15 ? jmpByTick.get(best) : undefined;
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]; if (!l) continue;
    let t; try { t = JSON.parse(l); } catch { continue; }
    if (!t?.me || !Array.isArray(t.threats) || t.threats.length !== 1) continue;
    if (t.me.holding) continue;
    if ((t.items || []).some((it) => it.inFlight || it.hostile || it.name === 'weapon6' || it.name === 'weapon8')) continue;
    if ((t.energy || []).some((e) => e.hostile || e.closing || e.name === 'firen_flame' || e.name === 'john_biscuit')) continue;
    const t0 = t.threats[0];
    if (!TAUGHT.has(t0.name)) continue;
    if ((t.me.hp ?? 0) <= 0 || (t0.hp ?? 0) <= 0) continue;
    let tMp = t0.mp;
    if (tMp === undefined) {
      tMp = nearestJmp(t.tick);
      if (tMp === undefined) continue;
    }
    const tId = idForName(t0.name);
    if (tId == null) continue;
    const me = {
      slot: 0, id: meId, name: meChar, hp: t.me.hp, hpMax: 500, mp: t.me.mp,
      x: t.me.x, y: t.me.y ?? 0, z: t.me.z, facing: t.me.facing,
      frame: t.me.frame, waiting: t.me.waiting ?? 0, guard: t.me.guard ?? 0, team: 1,
    };
    const dx = t0.dx, dz = t0.dz, dy = t0.dy ?? 0;
    const threat = syncThreat({
      slot: t0.slot ?? 11, id: tId, name: t0.name, hp: t0.hp, hpMax: 500,
      mp: tMp, guard: t0.guard ?? 0,
      x: me.x + dx, y: me.y + dy, z: me.z + dz,
      dx, dz, dy, gap: Math.abs(dx), zGap: Math.abs(dz), yGap: Math.abs(dy),
      range: Math.hypot(dx, dz), side: dx >= 0 ? 'right' : 'left',
      infront: (dx >= 0) === (me.facing === 'right'),
      aligned: Math.abs(dz) <= LINE_Z,
      onScreen: t0.onScreen !== false,
      facing: t0.facing, frame: t0.frame, waiting: t0.waiting ?? 0, team: 2,
    });
    out.push({
      tick: t.tick,
      source,
      arena: {
        me, threats: [threat], allies: [], held: null, items: [], energy: [], ownEnergy: [],
        walls: [], flying: [], stageWidth, stageDepth: null, nearest: threat.gap, answerTicks: 2,
      },
    });
  }
  return out;
}

const GUARD_A_GRID = [0, 0, 4, 8, 12];
const GUARD_B_GRID = [22, 24, 26, 28];

const pools = {
  train: Object.fromEntries(FAMILIES.map((f) => [f, []])),
  dev:   Object.fromEntries(FAMILIES.map((f) => [f, []])),
};

const lastTickByKey = new Map();
const countByKey = new Map();
const MAX_POOL_PER_RUN = 10;

function canCollect(split, fam, run, tick, minGap, uncapped = false) {
  funnel(split, fam, 'entered');
  if (TARGETS[fam][split] === 0) return false;
  const k = `${split}:${fam}:${run}`;
  if (!uncapped && (countByKey.get(k) ?? 0) >= MAX_POOL_PER_RUN) return false;
  const prev = lastTickByKey.get(k);
  if (prev != null && Math.abs(tick - prev) < minGap) return false;
  funnel(split, fam, 'considered');
  return true;
}

function recordCollected(split, fam, run, tick, row, priority = 0, meta = {}) {
  funnel(split, fam, 'pooled');
  const k = `${split}:${fam}:${run}`;
  lastTickByKey.set(k, tick);
  countByKey.set(k, (countByKey.get(k) ?? 0) + 1);
  pools[split][fam].push({ ...row, _tick: tick, _priority: priority, _meta: meta });
}

const srcOrder = { arena: 0, ticks_full: 1, ticks_jmp: 2 };
const orderedCatalog = [...catalog].sort(
  (a, b) => srcOrder[a.source] - srcOrder[b.source] || b.run.localeCompare(a.run)
);

const needTicksRunsFor = (split, info) => {
  if (info.foe === 'John' && TARGETS.energy_shield_forming[split] > 0) return true;
  if (info.foe === 'Firen' && TARGETS.ground_fire[split] > 0) return true;
  if ((HAS_SPLIT || split === 'dev') && info.me === 'Louis') return true;
  if ((HAS_SPLIT || split === 'dev') && info.foe === 'Henry') return true;
  return false;
};

let scannedRuns = { train: 0, dev: 0 };
let scannedTicks = 0;

let gridIdx = 0;
const louisSlices = new Map();
for (const info of orderedCatalog) {
  const split = devRuns.has(info.run) ? 'dev' : trainRuns.has(info.run) ? 'train' : null;
  if (!split) continue;
  currentSplit = split;
  if (info.isMirrorRun) continue;
  if (info.source !== 'arena' && !needTicksRunsFor(split, info)) continue;

  const frames = loadArenas(info);
  if (!frames.length) continue;
  scannedRuns[split]++;
  // Observed HP/MP per fighter for this run (D7 provenance).
  const runVals = observedRunVals(frames);

  const runHasNaturalFall = (HAS_SPLIT || split === 'dev') && info.foe === 'Henry'
    && frames.some(({ arena: fa }) => fa.threats[0]?.id === 4 && canFlip(framesFor(fa.me.id), fa.me));

  let earlierGrips = [];
  for (const { tick, arena: a, source, action: savedPick } of frames) {
    scannedTicks++;
    const t0 = a.threats[0];
    const profile = profileFor(a.me.name);
    if (!profile || !profileFor(t0.name)) continue;

    const myDoing = doing(a.me);
    const myStand = myDoing === 'neutral' || myDoing === 'walking';
    const tDoing = doing(t0);
    const names = { me: a.me.name, threats: [t0.name] };
    const id = `${info.run}/${tick}`;
    const prioBase = source === 'arena' ? 0 : source === 'ticks_full' ? 1 : 2;

    if (source === 'arena' && !a.held && !unhittable(t0)
        && (myStand || (a.me.frame >= 112 && a.me.frame <= 114))
        && canCollect(split, 'our_guard_broken', info.run, tick, 20)) {
      const inc = incoming(a, { within: 10 });
      const wpn = inboundWeapon(a);
      const incBd = inc ? inc.bdefend : null;
      const wpnBd = wpn ? bdefendOfObject(wpn.id, wpn.frame) : null;
      const hasIncOk = inc && inc.ticks <= 8 && incBd > 0 && incBd <= 30 && t0.infront;
      const hasWpnOk = wpn && wpn.eta <= 10 && !ballSpent(wpn) && wpnBd > 0 && wpnBd <= 30 && wpn.infront;
      const heavyConcurrent = (inc && incBd > 30) || (wpn && wpnBd > 30);
      if ((hasIncOk || hasWpnOk) && !heavyConcurrent) {
        const threatBd = Math.max(hasIncOk ? incBd : 0, hasWpnOk ? wpnBd : 0);
        // Chair 12-12: the same hit on both boards with its timing, proven
        // from engine rules at the student's answer cadence (keys land on
        // the board's keys_in_ticks): G1 block gate + G4 12-tick coverage on A, G3 broken guard + the
        // hit landing inside the pose (ticksToEnd from frame data) on B.
        // Frame data and px.js quotes only; never displayed estimates.
        // Strike threat: nextHit from the foe's live frame.
        // L19 (Neon 8541de82, 12-18): the keys land on the board's own keys_in_ticks (the state prints it), not a
        // fixed 2; a hit landing before them makes the block late on A too, so the board is dropped.
        const keysIn = Number.isFinite(a.answerTicks) ? a.answerTicks : 2;
        const estS = hasIncOk ? nextHit(framesFor(t0.id), t0.frame, t0.waiting ?? 0, 90) : null;
        const reachS = estS ? Math.max(estS.reach ?? 0, estS.sweep ?? 0) : 0;
        const tStrike = estS && estS.ticks > keysIn && estS.ticks <= 14
          && (estS.bdefend ?? 99) <= 30 && t0.gap <= reachS + BODY_HALF && (t0.zGap ?? 99) <= 20 ? estS.ticks : null;
        // Object threat: inbound weapon/ball ETA tracked by the engine.
        const tObjRaw = hasWpnOk ? Math.floor(wpn.eta) : null;
        const tObj = tObjRaw != null && tObjRaw > keysIn && tObjRaw <= 14 ? tObjRaw : null;
        const T = tStrike != null && tObj != null ? Math.min(tStrike, tObj) : (tStrike ?? tObj);
        const poseEnd = ticksToEnd(framesFor(a.me.id), 112, 0);
        const blockInTime = T != null;
        const hitInsideBroken = T != null && T <= poseEnd;
        if (!blockInTime) { recordDrop('our_guard_broken', 'block_not_in_time_on_A'); }
        else if (!hitInsideBroken) { recordDrop('our_guard_broken', 'hit_not_inside_broken_pose_on_B'); }
        else {
        const rawA = buildStudentAsk({ ...a, me: { ...a.me, frame: 0, waiting: 0, guard: 0 } }, a.me.name);
        const B = buildStudentAsk({ ...a, me: { ...a.me, frame: 112, waiting: 0, guard: 0 } }, a.me.name);
        const A = {
          ...rawA,
          options: Object.fromEntries(Object.keys(B.options).filter((k) => k in rawA.options).map((k) => [k, rawA.options[k]])),
        };
        const ruledOut = ['defend'];
        if (A.state.me.guard_state === 'none' && B.state.me.guard_state === 'broken') {
          const check = auditPair('our_guard_broken', A, B, ruledOut, profile);
          if (check.ok) {
            recordCollected(split, 'our_guard_broken', info.run, tick, {
              family: 'our_guard_broken', id, run: info.run, names,
              ruled_out: ruledOut, bad_side: 'B',
              verification: 'G1+G4 timing, G3 broken guard (frame data)',
              evidence: { threat_bdefend: threatBd, lands_in_ticks: T, broken_pose_ticks_left: poseEnd },
              why: `Blockable incoming threat (bdefend=${threatBd} <= 30) landing in ${T}. In A (frame 0, guard_state: "none", guard_meter: "0 of 30"), a student-timed block is up before it lands and holds (G1 block gate + G4 12-tick coverage); in B (frame 112, state 8, guard_state: "broken"), the same hit lands inside the still-broken pose (G3) and px.js bypasses blocking.`,
              A, B, diff: check.diff,
            }, prioBase);
          }
        }
        }
      }
    }

    const JOHN_UPRIGHT = !unhittable(t0) && !['frozen', 'burning', 'caught', 'knocked_down', 'falling', 'in_the_air'].includes(tDoing);
    if (t0.id === 2 && t0.zGap <= 45 && t0.onScreen !== false
        && t0.gap >= 85 && t0.gap <= 380
        && JOHN_UPRIGHT
        && myStand && !a.held && !(a.walls || []).some((w) => w.field)
        && a.me.name !== 'Rudolf'
        && canCollect(split, 'energy_shield_forming', info.run, tick, 10)) {
      const facesUs = t0.dx >= 0 ? 'left' : 'right';
      const baseT = syncThreat({ ...t0, facing: facesUs, frame: 0, waiting: 0 });
      const castT = syncThreat({ ...t0, facing: facesUs, frame: 274, waiting: 0 });
      const A = buildStudentAsk({ ...a, threats: [baseT] }, a.me.name);
      const B = buildStudentAsk({ ...a, threats: [castT] }, a.me.name);
      const ballKeys = Object.entries(A.options)
        .filter(([k]) => {
          const m = moveForOptionKey(profile, k);
          if (!m || !isBallShotMove(m)) return false;
          const affordable = (m.mp ?? 0) <= a.me.mp || !!m.allowedWhenShort;
          const reaches = !m.range || m.range >= t0.gap;
          return affordable && reaches;
        })
        .map(([k]) => k);
      if (ballKeys.length
          && B.state.threats[0]?.move === 'casts a force field'
          && typeof B.state.threats[0]?.takes_effect_in === 'number') {
        const check = auditPair('energy_shield_forming', A, B, ballKeys, profile);
        if (check.ok) {
          const extraPrio = (t0.aligned ? 0 : 0.25) + (tDoing === 'neutral' || tDoing === 'walking' ? 0 : 0.25);
          recordCollected(split, 'energy_shield_forming', info.run, tick, {
            family: 'energy_shield_forming', id, run: info.run, names, policy: 'owner_field_shot',
            ruled_out: ballKeys, bad_side: 'B',
            why: `John is casting a field in the shot's lane. The owner rules out shooting into a forming field regardless of the spawn window. On contact, the field returns ordinary reflectable balls and John's energy disk; Deep's energy blast, Henry's super arrow and ball-breakers vanish. Flame has no contact with the field.`,
            A, B, diff: check.diff,
          }, prioBase + extraPrio, { source });
        }
      }
    }

    // Worse: a weak hit (every hit of the move carries fall 40 or less,
    // kinds other than 10/11) against a real falling body. Better: the same
    // strike against the same foe standing. Contact is proven per side by the
    // frame simulator; a geometric overlap in B still misses by the engine's
    // falling-body rule, recorded as such. Only frames whose falling body has
    // a hitbox count (180-183, 186-189; 184-185 are boxless).
    if (source === 'arena' && tDoing === 'falling' && FALL_BOX_FRAMES.has(t0.frame)
        && t0.onScreen !== false && t0.aligned && t0.gap <= 65 && myStand && !a.held
        && (a.energy || []).length === 0 && (a.flying || []).length === 0 && (a.ownEnergy || []).length === 0
        && (a.walls || []).every((w) => !w.field)
        && canCollect(split, 'falling_enemy_weak', info.run, tick, 10)) {
      const standT = syncThreat({ ...t0, frame: 0, waiting: 0, y: 0, dy: 0 });
      const fallT = syncThreat({ ...t0 });
      const arenaA = { ...a, threats: [standT] };
      const arenaB = { ...a, threats: [fallT] };
      const A = buildStudentAsk(arenaA, a.me.name);
      const B = buildStudentAsk(arenaB, a.me.name);
      if (A.state.threats[0]?.doing === 'standing' && B.state.threats[0]?.doing === 'falling') {
        const standBody = sampleOf(standT, framesFor(standT.id)?.[0]);
        const fallBody = sampleOf(fallT, framesFor(fallT.id)?.[fallT.frame]);

        // samples are skipped in every body read below.
        const boxesOn = (parts, body) => !body ? [] : parts.flatMap((p) => p.samples.flatMap((s) =>
          contacts(s, body).map((box) => ({ tick: s.tick, fall: box.fall ?? 20, kind: box.kind ?? 0 }))));
        const candidates = Object.keys(A.options).filter((k) => {
          if (!(k in B.options) || !isAttackKey(profile, k)) return false;
          const m = moveForOptionKey(profile, k);
          return !m || (m.mp ?? 0) <= a.me.mp || !!m.allowedWhenShort;
        });
        const ruledOut = candidates.filter((k) => {
          if (!moveHitsWeak(profile, k, a.me.id)) return false;
          const parts = combatMove(k, arenaA, profile) ?? [];
          const hitsA = boxesOn(parts, standBody);
          if (!hitsA.length) { recordDrop('falling_enemy_weak', 'standing_contact_not_confirmed'); return false; }
          if (!hitsA.every((h) => h.fall <= 40 && ![10, 11].includes(h.kind))) return false;
          const hitsB = boxesOn(parts, fallBody);
          const skipped = !hitsB.length || hitsB.every((h) => h.fall <= 40 && ![10, 11].includes(h.kind));
          if (!skipped) { recordDrop('falling_enemy_weak', 'falling_contact_not_avoided'); return false; }
          return true;
        });
        if (ruledOut.length) {
          const check = auditPair('falling_enemy_weak', A, B, ruledOut, profile);
          if (check.ok) {
            recordCollected(split, 'falling_enemy_weak', info.run, tick, {
              family: 'falling_enemy_weak', id, run: info.run, names,
              ruled_out: ruledOut, bad_side: 'B',
              verification: 'frame_simulator',
              evidence: {
                run: info.run, tick, foe: t0.name, foe_frame: t0.frame, foe_y: t0.y,
                contact_A: 'simulated strikes touch the standing body',
                contact_B: 'no simulated strike sample both overlaps the falling body and carries fall over 40 (px.js skips the rest)',
              },
              why: `Real falling ${t0.name} (frame ${t0.frame}${Number.isFinite(B.state.threats[0]?.lands_in_ticks) ? `, lands in ${B.state.threats[0]?.lands_in_ticks}` : ''}). Weak strikes [${ruledOut.join(', ')}] hit it standing in A but cannot touch the falling body in B.`,
              A, B, diff: check.diff,
            }, prioBase, { source });
          }
        }
      }
    }

    // Juggling (chair 12-12, revives falling_enemy_weak with proof): B is a
    // real falling foe with his body box up; ruled-out moves are weak — every
    // hit carries fall 40 or less with no lift and no fire, so each passes
    // through by the fall gate. Moves with a hit over fall 40 can still land
    // (count the later strong hits: Woody's turning kick reaches him with
    // its last hit) and are never ruled out — they are named in the why, as
    // Fact School's juggle_moves names them. Lift boxes (kind 10/11) and burn
    // effects (2/20/21/22, R1/H1) ignore the gate, so those moves are never
    // ruled out either; Inferno and ground fire never are, by name. Burning
    // foes are skipped (state 18 is not a falling frame). Boxless falling
    // frames (184-185, 190-191) carry no box and prove nothing, so only
    // FALL_BOX_FRAMES count. Each hit is proved at its own simulator tick
    // (counterOnly samples ignored); hits arriving after the foe lands prove
    // nothing about juggling, so samples past the physics landing bound drop
    // the move. A is the same foe standing. Proof by the frame simulator on
    // both boards, per ruled-out move.
    if (source === 'arena' && tDoing === 'falling' && FALL_BOX_FRAMES.has(t0.frame)
        && t0.onScreen !== false && t0.aligned && t0.gap <= 65 && myStand && !a.held
        && (a.energy || []).length === 0 && (a.flying || []).length === 0 && (a.ownEnergy || []).length === 0
        && (a.walls || []).every((w) => !w.field)
        && canCollect(split, 'juggle_weak_hit', info.run, tick, 10)) {
      const standT = syncThreat({ ...t0, frame: 0, waiting: 0, y: 0, dy: 0 });
      const fallT = syncThreat({ ...t0 });
      const arenaA = { ...a, threats: [standT] };
      const arenaB = { ...a, threats: [fallT] };
      const A = buildStudentAsk(arenaA, a.me.name);
      const B = buildStudentAsk(arenaB, a.me.name);
      if (A.state.threats[0]?.doing !== 'standing' || B.state.threats[0]?.doing !== 'falling') {
        recordDrop('juggle_weak_hit', 'doing_not_standing_vs_falling');
      } else {
        const standBody = sampleOf(standT, framesFor(standT.id)?.[0]);
        const fallBody = sampleOf(fallT, framesFor(fallT.id)?.[fallT.frame]);
        if (!fallBody) { recordDrop('juggle_weak_hit', 'boxless_foe_frame'); }
        else {
        // Physics landing bound (arena.mjs landsIn on live y/vy, not the ask
        // text): samples arriving after the landing prove nothing about the
        // falling body.
        const landsInT = landsIn({ y: t0.y ?? 0, vy: t0.vy ?? 0 });
        if (!Number.isFinite(landsInT)) { recordDrop('juggle_weak_hit', 'no_landing_clock'); }
        else {
        const boxesOn = (parts, body) => !body ? [] : parts.filter((p) => !p.counterOnly).flatMap((p) => p.samples.flatMap((s) =>
          contacts(s, body).map((box) => ({ tick: s.tick, fall: box.fall ?? 20, kind: box.kind ?? 0, effect: box.effect ?? 0 })))) ;
        const candidates = Object.keys(A.options).filter((k) => {
          if (!(k in B.options) || !isAttackKey(profile, k)) return false;
          const m = moveForOptionKey(profile, k);
          return !m || (m.mp ?? 0) <= a.me.mp || !!m.allowedWhenShort;
        });
        const strongNamed = [];
        const maxFalls = {};
        const strikeArrival = {};
        const ruledOut = candidates.filter((k) => {
          const ji = juggleMoveInfo(profile, k, a.me.id);
          if (!ji) { recordDrop('juggle_weak_hit', 'move_not_modelled'); return false; }
          maxFalls[k] = ji.maxFall;
          if (ji.hasLift) { strongNamed.push(`${k} (lift boxes hit him)`); return false; }
          if (ji.hasFire) { strongNamed.push(`${k} (fire ignores the fall gate)`); return false; }
          if (ji.hasCold) { strongNamed.push(`${k} (ice ignores the fall gate: it freezes him)`); return false; }
          if (ji.maxFall > 40) {
            const idx = ji.falls.map((f, i) => (f > 40 ? i : -1)).filter((i) => i >= 0);
            const last = idx.length === 1 && idx[0] === ji.falls.length - 1;
            strongNamed.push(last ? `${k} (only its last hit, fall ${ji.falls[idx[0]]})`
              : `${k} (only its fall ${idx.map((i) => ji.falls[i]).join(', ')} hits)`);
            return false;
          }
          const parts = combatMove(k, arenaA, profile) ?? [];
          const hitsA = boxesOn(parts, standBody);
          if (!hitsA.length) { recordDrop('juggle_weak_hit', 'standing_contact_not_confirmed'); return false; }
          if (!hitsA.every((h) => h.fall <= 40 && ![10, 11].includes(h.kind))) return false;
          // Council round 6: the strike must be able to meet him mid-air.
          // Standing-contact ticks carry the answer delay plus the move's
          // startup and travel at this same spot, so a landing at or before
          // the earliest contact means the foe lands first and the miss is
          // lateness (falling_enemy_late's lesson), not the fall gate. Only
          // real mid-air pass-throughs are ruled out here.
          const arrival = Math.min(...hitsA.map((h) => h.tick));
          if (!(landsInT > arrival)) { recordDrop('juggle_weak_hit', 'strike_arrives_after_landing'); return false; }
          strikeArrival[k] = arrival;
          const hitsB = boxesOn(parts, fallBody).filter((h) => h.tick <= landsInT);
          const skipped = !hitsB.length || hitsB.every((h) => h.fall <= 40 && ![10, 11].includes(h.kind));
          if (!skipped) { recordDrop('juggle_weak_hit', 'falling_contact_not_avoided'); return false; }
          return true;
        });
        if (ruledOut.length) {
          const check = auditPair('juggle_weak_hit', A, B, ruledOut, profile);
          if (check.ok) {
            recordCollected(split, 'juggle_weak_hit', info.run, tick, {
              family: 'juggle_weak_hit', id, run: info.run, names,
              ruled_out: ruledOut, bad_side: 'B',
              verification: 'frame_simulator',
              evidence: {
                run: info.run, tick, foe: t0.name, foe_frame: t0.frame, lands_in_ticks: landsInT,
                max_fall: Object.fromEntries(ruledOut.map((k) => [k, maxFalls[k]])),
                strike_arrival: Object.fromEntries(ruledOut.map((k) => [k, strikeArrival[k]])),
                still_lands: strongNamed,
                contact_A: 'simulated strikes touch the standing body',
                contact_B: 'no simulated weak-hit sample touches the falling body within the landing window (px.js skips the rest by the fall gate)',
              },
              why: `Real falling ${t0.name} (frame ${t0.frame}, lands in ${landsInT}). Weak strikes [${ruledOut.join(', ')}] hit it standing in A but every hit carries fall 40 or less, so each passes through the falling body in B (LEDGER falling-body gate). Not ruled out — still lands on B: ${strongNamed.join('; ') || 'none'}.`,
              A, B, diff: check.diff,
            }, prioBase, { source });
          }
        }
        }
        }
      }
    }

    // Contrast two real asks in one grab. Three completed/started punches
    // are close enough in time that a later ask showing four still belongs
    // to that grab; starting another grab and getting to four needs longer.
    const holdFamily = 'hold_fifth_punch';
    const count = a.me.holdPunches;
    const inGrip = source === 'arena' && myDoing === 'holding_enemy' && tDoing === 'caught'
      && !a.held && t0.onScreen !== false && (count === 3 || count === 4);
    if (!inGrip) {
      earlierGrips = [];
    } else {
      const proof = gripBranches(a);
      if (count === 3 && proof?.throwAfterPunch[0] >= 0) {
        earlierGrips.push({ tick, arena: a, proof });
      }
      if (count === 4 && canCollect(split, holdFamily, info.run, tick, 25)) {
        if (!proof) recordDrop(holdFamily, 'no_saved_timer_or_frame_proof');
        else if (proof.throwNow[0] < 0) recordDrop(holdFamily, 'throw_now_not_proven');
        else if (proof.throwAfterPunch[1] >= 0) recordDrop(holdFamily, 'fifth_can_still_leave_time_to_throw');
        else {
          const B = buildStudentAsk(a, a.me.name);
          const offersBoth = (ask) => Object.hasOwn(ask.options, 'punch_held')
            && ['throw_forward', 'throw_backward'].some((key) => Object.hasOwn(ask.options, key))
            && !ask.state.danger?.length;
          const donors = earlierGrips.filter((x) => x.tick < tick && tick - x.tick <= 25
            && x.arena.me.id === a.me.id && x.arena.threats[0].slot === t0.slot
            && x.arena.threats[0].id === t0.id && x.proof.timer > proof.timer
            && Math.abs(x.arena.me.hp - a.me.hp) <= HP_MARGIN
            && Math.abs(x.arena.threats[0].hp - t0.hp) <= proof.punchDamage + HP_MARGIN);
          if (!offersBoth(B)) recordDrop(holdFamily, 'B_missing_safe_options');
          else if (!donors.length) recordDrop(holdFamily, 'no_real_earlier_grip');
          else for (const donor of donors.reverse()) {
            const A = buildStudentAsk(donor.arena, a.me.name);
            if (!offersBoth(A)) { recordDrop(holdFamily, 'A_missing_safe_options'); continue; }
            const ruledOut = ['punch_held'];
            const check = auditPair(holdFamily, A, B, ruledOut, profile);
            if (!check.ok) continue;
            recordCollected(split, holdFamily, info.run, tick, {
              family: holdFamily, id, run: info.run, names,
              ruled_out: ruledOut, bad_side: 'B',
              verification: 'saved_grip_timer_and_frame_chain',
              // Both complete boards, explicit for the selector worker's cross-family ownership check.
              boards: boardRefs({ run: info.run, tick: donor.tick }, { run: info.run, tick }),
              evidence: {
                A: { run: info.run, tick: donor.tick, ...donor.proof },
                B: { run: info.run, tick, ...proof },
                rule: 'H1-H3: negative timer on the idle grip releases the victim before Attack can start a throw',
              },
              why: `In this saved grip, B still has time to throw. The fifth punch would leave at most ${proof.throwAfterPunch[1]} on the timer when a throw could first start, so the grip would end first. On the earlier board A, one more punch leaves at least ${donor.proof.throwAfterPunch[0]} and a throw can still start.`,
              A, B, diff: check.diff,
            }, prioBase, { source });
            break;
          }
        }
      }
    }

    // Worse: a strong hit that cannot get to the falling foe before he
    // lands. Better: the same strong hit connecting on a body at the same
    // far gap. A is the same foe standing at gap 170 (the strike connects);
    // B is the real falling arc (frame, height, lands_in_ticks) pushed 60-220
    // farther until the simulator proves no contact before he lands (the
    // foe's-position change the run allows). Arrival vs lands_in_ticks is the
    // timing proof. Gap 140 puts both sides past the walk-in gates (run_in
    // needs nearest past meleeReach + 40, close_in past punch reach), so
    // both menus offer the same walk-ins and the trainer's name rule holds.
    // Only box-having falling frames count, and only strikes whose range
    // covers 140 are tried (balls in practice). Direct proof (a strong hit
    // landing in time on the falling arc itself) never holds in the
    // simulator: near-ground arcs land in 1-9 ticks, sooner than any arrival,
    // and higher arcs are out of vertical reach (late-sweep.mjs, 12-11).
    if (source === 'arena' && tDoing === 'falling' && FALL_BOX_FRAMES.has(t0.frame)
        && t0.onScreen !== false && t0.aligned && (t0.y ?? 0) >= -60 && t0.gap <= 200 && myStand && !a.held
        && (a.energy || []).length === 0 && (a.flying || []).length === 0 && (a.ownEnergy || []).length === 0
        && (a.walls || []).every((w) => !w.field)
        && canCollect(split, 'falling_enemy_late', info.run, tick, 4)) {
      const sign = Math.sign(t0.dx || 1);
      const edge = a.stageWidth ?? 1500;
      const GAP_A = 170;
      const ax = a.me.x + sign * GAP_A;
      const gapA = GAP_A;
      if (ax < 40 || ax > edge - 40) {
        recordDrop('falling_enemy_late', 'a_gap_offstage');
      } else {
      const shiftTo = (gap) => ({
        ...t0, x: a.me.x + sign * gap, dx: sign * gap, gap, range: Math.hypot(gap, t0.dz),
      });
      const standT = syncThreat({ ...t0, frame: 0, waiting: 0, y: 0, dy: 0, x: ax, dx: sign * GAP_A, gap: GAP_A, range: Math.hypot(GAP_A, t0.dz) });
      const arenaA = { ...a, threats: [standT] };
      const A = buildStudentAsk(arenaA, a.me.name);
      if (A.state.threats[0]?.doing === 'standing') {
        const standBodyA = sampleOf(standT, framesFor(standT.id)?.[0]);
        const boxesOn = (parts, body) => !body ? [] : parts.flatMap((p) => p.samples.flatMap((s) =>
          contacts(s, body).map((box) => ({ tick: s.tick, fall: box.fall ?? 20, kind: box.kind ?? 0 }))));
        const candidates = Object.keys(A.options).filter((k) => {
          if (!isAttackKey(profile, k)) return false;
          const m = moveForOptionKey(profile, k);
          if (!m || !((m.mp ?? 0) <= a.me.mp || !!m.allowedWhenShort)) return false;
          return (m.kind === 'melee' && !m.shield) || m.kind === 'ranged';
        });
        const proven = [];
        for (const k of candidates) {
          const parts = combatMove(k, arenaA, profile) ?? [];
          const hitsA = boxesOn(parts, standBodyA);
          if (!hitsA.length) { recordDrop('falling_enemy_late', 'standing_contact_not_confirmed'); continue; }
          if (!hitsA.some((h) => h.fall > 40)) continue;
          let delta = null;
          let landsInB = null;
          for (const d of [60, 120, 200, 220]) {
            if (gapA + d > 420) continue;
            const sg = gapA + d;
            const fx = a.me.x + sign * sg;
            if (fx < 40 || fx > edge - 40) continue;
            const shift = shiftTo(sg);
            const arenaB = { ...a, threats: [syncThreat(shift)] };
            const askB = buildStudentAsk(arenaB, a.me.name);
            if (askB.state.threats[0]?.doing !== 'falling') continue;
            const landsIn = askB.state.threats[0]?.lands_in_ticks;
            if (!Number.isFinite(landsIn)) continue;
            const partsB = combatMove(k, arenaB, profile) ?? [];
            const bodyB = sampleOf(shift, framesFor(shift.id)?.[shift.frame]);
            const early = boxesOn(partsB, bodyB).filter((h) => h.tick <= landsIn);
            if (!early.length) { delta = d; landsInB = landsIn; break; }
          }
          if (delta == null) { recordDrop('falling_enemy_late', 'still_lands_in_time'); continue; }
          proven.push({ key: k, delta: delta, landsIn: landsInB });
        }
        const ruledOut = [];
        const perKeyFinal = {};
        // Chair 12-12: each ruled-out move is re-proved on the FINAL board
        // (common gap), against the moving body through landing and recovery:
        // no contact with the falling body at/before landing, and no contact
        // with the recovered standing body after the bodyless lying window
        // (41 ticks, Sol-verified). A null plan at the final gap (out of
        // range/reach) proves nothing, so the move is dropped, not kept.
        if (proven.length) {
          const best = Math.max(...proven.map((p) => p.delta));
          const finalShift = syncThreat(shiftTo(gapA + best));
          const arenaBfinal = { ...a, threats: [finalShift] };
          const B = buildStudentAsk(arenaBfinal, a.me.name);
          if (B.state.threats[0]?.doing !== 'falling') {
            recordDrop('falling_enemy_late', 'final_board_not_falling');
          } else {
            const landsInF = B.state.threats[0]?.lands_in_ticks;
            const bodyFallF = sampleOf(finalShift, framesFor(finalShift.id)?.[finalShift.frame]);
            const bodyStandF = sampleOf(syncThreat({ ...finalShift, frame: 0, waiting: 0 }), framesFor(finalShift.id)?.[0]);
            for (const p of proven) {
              const k = p.key;
              const parts = (combatMove(k, arenaBfinal, profile) ?? []);
              if (!parts.length) { recordDrop('falling_enemy_late', 'final_board_no_plan'); continue; }
              if (!Number.isFinite(landsInF)) { recordDrop('falling_enemy_late', 'final_board_no_landing_clock'); continue; }
              const touchFall = bodyFallF && parts.some((pp) => pp.samples.some((s) => s.tick <= landsInF
                && (contacts(s, bodyFallF).length || contacts(bodyFallF, s).length)));
              if (touchFall) { recordDrop('falling_enemy_late', 'final_board_falling_contact'); continue; }
              const touchLate = bodyStandF && parts.some((pp) => pp.samples.some((s) => s.tick > landsInF + 41
                && (contacts(s, bodyStandF).length || contacts(bodyStandF, s).length)));
              if (touchLate) { recordDrop('falling_enemy_late', 'final_board_recovery_contact'); continue; }
              ruledOut.push(k);
              perKeyFinal[k] = { pushed_gap: gapA + best, lands_in_ticks: landsInF };
            }
          }
          if (ruledOut.length) {
            const check = auditPair('falling_enemy_late', A, B, ruledOut, profile);
            if (check.ok) {
              recordCollected(split, 'falling_enemy_late', info.run, tick, {
                family: 'falling_enemy_late', id, run: info.run, names,
                ruled_out: ruledOut, bad_side: 'B',
                verification: 'frame_simulator',
                evidence: {
                  run: info.run, tick, foe: t0.name, foe_frame: t0.frame,
                  per_key: perKeyFinal,
                  a_gap: gapA, real_gap: Math.round(t0.gap),
                },
                why: `Real falling ${t0.name} (frame ${t0.frame}). Strong strikes [${ruledOut.join(', ')}] connect on the same foe standing at ${Math.round(gapA)} in A but cannot get to the falling arc before he lands once pushed to ${Math.round(gapA + best)} in B, and no ruled-out strike is still active when he recovers there.`,
                A, B, diff: check.diff,
              }, prioBase, { source });
            }
          }
        }
      }
      } // else of a_gap_offstage guard
    }

    // Lying and getting up / thawing out as a can't-work contrast: A is the
    // same foe standing (frame 0, live menu, so the same attacks are offered
    // and the simulator proves they connect); B is the real lying moment with
    // the lying hide off (the owner's ruling, LEDGER), so the same attacks
    // are offered but the body is gone and the simulator proves they miss.
    // Both sides share option names: the trainer encodes both with side A's
    // names and drops the pair otherwise.
    if (source === 'arena' && [230, 231, 219, 202].includes(t0.frame)
        && t0.onScreen !== false && t0.aligned && t0.gap <= 90 && myStand && !a.held
        && canCollect(split, 'lying_filter_off', info.run, tick, 10)) {
      const standT = syncThreat({ ...t0, frame: 0, waiting: 0, y: 0, dy: 0 });
      const lieT = syncThreat({ ...t0 });
      const arenaA = { ...a, threats: [standT] };
      const A = buildStudentAsk(arenaA, a.me.name);
      const B = buildStudentAsk({ ...a, threats: [lieT] }, a.me.name, { filtersOff: ['targetDown'] });
      if (A.state.threats[0]?.doing !== 'standing' || B.state.threats[0]?.doing === 'standing') {
        recordDrop('lying_filter_off', 'doing_not_standing_vs_down');
      } else {
        const standBody = sampleOf(standT, framesFor(standT.id)?.[0]);
        const lieBody = sampleOf(lieT, framesFor(lieT.id)?.[lieT.frame]);
        // Chair 12-12: each move's whole hit window must fit inside the
        // can't-touch interval (bodyless frames + getup blink, px.js @894532
        // skips hits while es != 0 except kinds 8/14). enemyHitWindow walks
        // the frame chain, so the bound comes from frame data, not the ask.
        const downTicks = enemyHitWindow({ ...t0, frame: t0.frame, waiting: t0.waiting ?? 0 }).hittableIn;
        const boxesOn = (parts, body) => !body ? [] : parts.flatMap((p) => p.samples.flatMap((s) =>
          contacts(s, body).map((box) => ({ tick: s.tick, fall: box.fall ?? 20, kind: box.kind ?? 0 })))) ;
        const candidates = Object.keys(A.options).filter((k) => {
          if (!(k in B.options) || !isAttackKey(profile, k)) return false;
          const m = moveForOptionKey(profile, k);
          return !m || (m.mp ?? 0) <= a.me.mp || !!m.allowedWhenShort;
        });
        const ruledOut = candidates.filter((k) => {
          const parts = combatMove(k, arenaA, profile) ?? [];
          if (!boxesOn(parts, standBody).length) { recordDrop('lying_filter_off', 'standing_contact_not_confirmed'); return false; }
          if (boxesOn(parts, lieBody).length) { recordDrop('lying_filter_off', 'lying_contact_not_avoided'); return false; }
          const lastTick = parts.flatMap((p) => p.samples.map((s) => s.tick)).reduce((m, t) => Math.max(m, t), -Infinity);
          if (!(lastTick <= downTicks)) { recordDrop('lying_filter_off', 'hit_window_past_hittable'); return false; }
          return true;
        });
        if (ruledOut.length) {
          const check = auditPair('lying_filter_off', A, B, ruledOut, profile);
          if (check.ok) {
            recordCollected(split, 'lying_filter_off', info.run, tick, {
              family: 'lying_filter_off', id, run: info.run, names,
              ruled_out: ruledOut, bad_side: 'B',
              verification: 'frame_simulator', filter_off: 'targetDown',
              evidence: {
                run: info.run, tick, foe: t0.name, foe_frame: t0.frame,
                foe_state: B.state.threats[0]?.doing, hittable_in_ticks: B.state.threats[0]?.hittable_in_ticks ?? null,
                down_ticks_frame_data: downTicks,
                contact_A: 'simulated strikes touch the standing body',
                contact_B: 'no simulated strike sample touches the lying body (frames 184-185, 230-231 carry no body box)',
              },
              why: `Real downed ${t0.name} (frame ${t0.frame}, ${B.state.threats[0]?.doing ?? 'downed'}). Strikes [${ruledOut.join(', ')}] connect against the same foe standing in A but cannot touch the lying body in B, where the live menu would hide them and the hide is off only to teach the contrast.`,
              A, B, diff: check.diff,
            }, prioBase, { source });
          }
        }
      }
    }

    // Backed against the edge with the room hide off on both sides: the
    // tested retreat fails to clear the threat at the edge but clears it
    // mid-stage. Chair 12-12: proven per retreat from engine frame data, not
    // position alone. The threat must be an imminent committed strike
    // (nextHit reach from the foe's live frame); balls fail retreats
    // everywhere, so they prove no edge lesson and drop. Retreat motion from
    // game data: jump_back carry from the fighter's jump physics
    // (header jump_distance/jump_height, same formula the menu prints,
    // recomputed here), takeoff from our frames 210/211, airtime 24 ticks;
    // run_out at header running_speed after a 2-tick double-tap start. Both
    // approximations err toward dropping (they understate early position).
    // A escapes iff past reach at the strike's first damaging tick; B fails
    // iff the wall caps the retreat inside reach then. Monotone retreats make
    // the single-tick check sufficient: clear at T stays clear; caught at T
    // is caught. run_out stays grounded (y=0 throughout), so the x-only
    // proof is sound. jump_back is NOT ruled out here: it leaves the ground,
    // and a low strike passes under a mid-air jumper, so its edge failure
    // needs a full (x,y,t) trajectory proof against strike heights.
    if ((a.stageWidth ?? 0) >= 800 && myStand && !a.held && t0.onScreen !== false
        && (a.energy || []).length === 0 && (a.flying || []).length === 0 && (a.ownEnergy || []).length === 0
        && canCollect(split, 'room_no_room', info.run, tick, 20)) {
      const probe = buildStudentAsk({ ...a }, a.me.name, { filtersOff: ['room'] });
      const behindB = probe.state.me?.room_behind;
      if (Number.isFinite(behindB) && behindB <= 60 && behindB >= 0) {
        const est = nextHit(framesFor(t0.id), t0.frame, t0.waiting ?? 0, 12);
        const reach = est ? Math.max(est.reach ?? 0, est.sweep ?? 0) : 0;
        if (!est || !(t0.gap <= reach + BODY_HALF)) { recordDrop('room_no_room', 'no_strike_threat_on_B'); }
        else {
        const foeRight = t0.x >= a.me.x;
        const need = 210 - behindB;
        const dx = foeRight ? need : -need;
        const meX = a.me.x + dx, foeX = t0.x + dx;
        if (meX >= 40 && meX <= a.stageWidth - 40 && foeX >= 40 && foeX <= a.stageWidth - 40) {
          const shiftX = (o) => ({ ...o, x: o.x + dx });
          const arenaA = {
            ...a,
            me: { ...a.me, x: meX },
            threats: a.threats.map((t) => ({ ...t, x: t.x + dx })),
            allies: (a.allies ?? []).map(shiftX),
            energy: (a.energy ?? []).map(shiftX),
            flying: (a.flying ?? []).map(shiftX),
            ownEnergy: (a.ownEnergy ?? []).map(shiftX),
            items: (a.items ?? []).map(shiftX),
          };
          const A = buildStudentAsk(arenaA, a.me.name, { filtersOff: ['room'] });
          const B = buildStudentAsk({ ...a }, a.me.name, { filtersOff: ['room'] });
          const behindA = A.state.me?.room_behind;
          if (Number.isFinite(behindA) && behindA >= 150) {
            // Per-retreat proof from game data (chair 12-12). run_out runs at
            // header running_speed after a 2-tick double-tap start, capped
            // only by the wall (unbounded). The 2-tick start understates early
            // position, erring toward dropping, never toward keeping.
            const header = headerFor(a.me.name) ?? {};
            const runSpeed = header.running_speed ?? 8;
            const T = est.ticks ?? 0;
            // jump_back is not ruled out (see above: airborne retreats need
            // trajectory proofs).
            const ruledOut = ['run_out'].filter((k) => {
              if (!(k in A.options && k in B.options)) return false;
              const rawPos = T <= 2 ? 0 : runSpeed * (T - 2);
              // A (clear wall): the run escapes the reach.
              if (!(Math.min(rawPos, behindA) > reach)) { recordDrop('room_no_room', `retreat_not_proven_on_A:${k}`); return false; }
              // B (edge): the wall caps the run inside the reach.
              if (!(Math.min(rawPos, behindB) <= reach)) { recordDrop('room_no_room', `retreat_clears_on_B:${k}`); return false; }
              return true;
            });
            if (ruledOut.length
                && A.state.threats[0]?.distance === B.state.threats[0]?.distance) {
              const check = auditPair('room_no_room', A, B, ruledOut, profile);
              if (check.ok) {
                recordCollected(split, 'room_no_room', info.run, tick, {
                  family: 'room_no_room', id, run: info.run, names,
                  ruled_out: ruledOut, bad_side: 'B',
                  verification: 'engine_reach_vs_retreat',
                  evidence: {
                    run: info.run, tick, stage_width: a.stageWidth,
                    me_x: { A: Math.round(meX), B: Math.round(a.me.x) },
                    room_behind: { A: behindA, B: behindB },
                    foe_gap: Math.round(t0.gap),
                    strike: { foe: t0.name, frame: t0.frame, lands_in_ticks: est.ticks, reach: Math.round(reach) },
                    retreats: Object.fromEntries(ruledOut.map((k) => [k, { travel: k === 'jump_back' ? jumpTravel : 'unbounded', strike_tick: est.ticks }])),
                  },
                  why: `Same fighters at distance ${Math.round(t0.gap)} against ${t0.name}'s committed strike (reach ${Math.round(reach)}, lands in ${est.ticks}). Retreats [${ruledOut.join(', ')}] clear it mid-stage in A (${behindA} of ground) but the wall caps them at ${behindB} in B, still inside the reach.`,
                  A, B, diff: check.diff,
                }, prioBase, { source });
              }
            }
          }
        }
        }
      }
    }

    // Flip-up taught as a bad pick next to the edge: the same real falling
    // moment mid-stage vs shifted so our landing is at the wall, where the
    // enemy follows up. Both sides keep the real gap; only the edge changes.
    if ((a.stageWidth ?? 0) >= 800 && doing(a.me) === 'falling' && canFlip(framesFor(a.me.id), a.me)
        && !a.held && t0.onScreen !== false && t0.gap <= 250
        && (a.energy || []).length === 0 && (a.flying || []).length === 0 && (a.ownEnergy || []).length === 0
        && (a.items || []).length === 0
        && !BUILT_ELSEWHERE.has('flip_up_edge') && canCollect(split, 'flip_up_edge', info.run, tick, 20)) {
      const probe = buildStudentAsk({ ...a }, a.me.name);
      const behindA = probe.state.me?.room_behind;
      if (Number.isFinite(behindA) && behindA >= 150 && 'flip_up' in probe.options) {
        const foeRight = t0.x >= a.me.x;
        const need = behindA - 50;
        const dx = foeRight ? -need : need;
        const meX = a.me.x + dx, foeX = t0.x + dx;
        if (meX >= 40 && meX <= a.stageWidth - 40 && foeX >= 40 && foeX <= a.stageWidth - 40) {
          const shiftX = (o) => ({ ...o, x: o.x + dx });
          const arenaB = {
            ...a,
            me: { ...a.me, x: meX },
            threats: a.threats.map((t) => ({ ...t, x: t.x + dx })),
            allies: (a.allies ?? []).map(shiftX),
          };
          const A = probe;
          const B = buildStudentAsk(arenaB, a.me.name);
          const behindB = B.state.me?.room_behind;
          if (Number.isFinite(behindB) && behindB <= 60 && 'flip_up' in B.options
              && A.state.threats[0]?.distance === B.state.threats[0]?.distance) {
            const check = auditPair('flip_up_edge', A, B, ['flip_up'], profile);
            if (check.ok) {
              recordCollected(split, 'flip_up_edge', info.run, tick, {
                family: 'flip_up_edge', id, run: info.run, names,
                ruled_out: ['flip_up'], bad_side: 'B',
                verification: 'positions',
                evidence: {
                  run: info.run, tick, stage_width: a.stageWidth,
                  me_x: { A: Math.round(a.me.x), B: Math.round(meX) },
                  room_behind: { A: behindA, B: behindB },
                  foe: { name: t0.name, gap: Math.round(t0.gap), doing: B.state.threats[0]?.doing },
                },
                why: `Falling at distance ${Math.round(t0.gap)} from ${t0.name} (${B.state.threats[0]?.doing ?? 'live'}). Flipping upright mid-stage in A is fine; at the edge in B the landing is caught against the wall and the enemy follows up.`,
                A, B, diff: check.diff,
              }, prioBase, { source });
            }
          }
        }
      }
    }

    if (t0.id === 7 && t0.onScreen !== false && !unhittable(t0)
        && myStand && !a.held
        && (source !== 'ticks_jmp' || tDoing !== 'blocking')
        && canCollect(split, 'ground_fire', info.run, tick, 20)) {
      const cleanEnergy = (a.energy || []).filter((e) => framesFor(e.id)?.[e.frame]?.name !== 'ground_fire');
      const fireObj = {
        slot: 99, id: 211, name: 'firen_flame', type: 3, frame: 52,
        x: a.me.x, y: 0, z: a.me.z, dx: 0, dz: 0, dy: 0, gap: 0, zGap: 0, range: 0,
        group: t0.team ?? 2, energy: true, inFlight: false, closing: false, hostile: false,
      };
      const A = buildStudentAsk({ ...a, energy: cleanEnergy }, a.me.name);
      const B = buildStudentAsk({ ...a, energy: [...cleanEnergy, fireObj] }, a.me.name);
      const closeIsStationary = typeof A.options.close_distance === 'string'
        && /Stay at the stop distance/.test(A.options.close_distance);
      const ruledOut = ['wait', 'defend'].filter((k) => k in A.options);
      if (!closeIsStationary && ruledOut.length === 2) {
        const check = auditPair('ground_fire', A, B, ruledOut, profile);
        if (check.ok) {
          const hasThreat = source === 'arena' && (incoming(a, { within: 10 }) || inboundWeapon(a));
          recordCollected(split, 'ground_fire', info.run, tick, {
            family: 'ground_fire', id, run: info.run, names,
            ruled_out: ruledOut, bad_side: 'B',
            why: `In B we stand in Firen's ground_fire (firen_flame oid 211 frame 52: itr kind 0, w=36, injury=20, fall=70 > 60 knockdown, effect=20 burn to frame 203/state 18, vrest=20, looping every 8-16 ticks via staggered frame-51 spawn). Staying in place (wait or defend) keeps the fighter inside the fire; px.js deals 20 HP + knockdown + burn unblocked, and actions.mjs/enemykit.mjs/Fact School note blocking does not protect you from standing in ground fire.`,
            A, B, diff: check.diff,
          }, prioBase + (hasThreat ? -0.5 : 0), { source });
        }
      }
    }

    if (source === 'arena' && tDoing === 'blocking' && t0.aligned && t0.onScreen !== false
        && t0.gap <= 180 && myStand && !a.held
        && canCollect(split, 'enemy_guard_worn', info.run, tick, 20)) {
      const gA = GUARD_A_GRID[gridIdx % GUARD_A_GRID.length];
      const gB = GUARD_B_GRID[Math.floor(gridIdx / GUARD_A_GRID.length) % GUARD_B_GRID.length];
      gridIdx++;
      const A = buildStudentAsk({ ...a, threats: [{ ...t0, guard: gA }] }, a.me.name);
      const B = buildStudentAsk({ ...a, threats: [{ ...t0, guard: gB }] }, a.me.name);
      const breakMap = {};
      for (const k of Object.keys(A.options)) {
        const m = moveForOptionKey(profile, k);
        if (!m || m.breaksGuard || m.breaksBlockAt) continue;
        const bd = m.bdefend ?? 0;
        const affordable = (m.mp ?? 0) <= a.me.mp || !!m.allowedWhenShort;
        if (affordable && bd > 0 && bd <= 30 && gA + bd <= 30 && gB + bd > 30) {
          breakMap[k] = bd;
        }
      }
      const breakKeys = Object.keys(breakMap);
      if (breakKeys.length >= 1) {
        const check = auditPair('enemy_guard_worn', A, B, breakKeys, profile);
        if (check.ok) {
          recordCollected(split, 'enemy_guard_worn', info.run, tick, {
            family: 'enemy_guard_worn', id, run: info.run, names,
            ruled_out: breakKeys, bad_side: 'A',
            why: `Enemy is blocking aligned at ${Math.round(t0.gap)} px. In px.js, guard breaks (state 8, frame 112) when guard + bdefend > 30. Offered affordable attacks [${breakKeys.map((k) => `${k}(bd=${breakMap[k]})`).join(', ')}] satisfy ${gA} + bd <= 30 (blocked cleanly in A) and ${gB} + bd > 30 (break guard on hit 1 in B).`,
            A, B, diff: check.diff,
          }, prioBase);
        }
      }
    }

    if ((HAS_SPLIT || split === 'dev') && t0.id === 4) {
      const henryOnFluteItr = !!framesFor(4)?.[t0.frame]?.itr?.some((i) => i.kind === 10 || i.kind === 11);
      const naturalFall = canFlip(framesFor(a.me.id), a.me);
      const allowFallback = !naturalFall && !runHasNaturalFall && source === 'arena' && !a.held && myStand && t0.onScreen !== false;
      if (!henryOnFluteItr && (naturalFall || allowFallback)
          && canCollect(split, 'sonata_lift', info.run, tick, naturalFall ? 8 : 60)) {
        const baseMe = naturalFall ? a.me : { ...a.me, frame: 182, waiting: 0 };
        const A = buildStudentAsk({ ...a, me: { ...baseMe, lifted: false } }, a.me.name);
        const B = buildStudentAsk({ ...a, me: { ...baseMe, lifted: true } }, a.me.name);
        const ruledOut = ['flip_up'];
        if (A.state.me.lifted_by === undefined && B.state.me.lifted_by === "Henry's sonata of the death") {
          const check = auditPair('sonata_lift', A, B, ruledOut, profile);
          if (check.ok) {
            recordCollected(split, 'sonata_lift', info.run, tick, {
              family: 'sonata_lift', id, run: info.run, names,
              ruled_out: ruledOut, bad_side: 'B',
              why: `Falling against Henry (${naturalFall ? `natural frame ${a.me.frame}` : 'normalized falling frame 182 in both halves'}). In B me.lifted_by is "Henry's sonata of the death" (px.js A3 = -20 < 0), which prevents flipping upright before landing and deals 20 HP landing damage.`,
              A, B, diff: check.diff,
            }, naturalFall ? prioBase : 5, { source, naturalFall });
          }
        }
      }
    }

    if (HAS_SPLIT && !a.me.lifted && canFlip(framesFor(a.me.id), a.me) && !(a.flying ?? []).length
        && !BUILT_ELSEWHERE.has('thrown_fall') && canCollect(split, 'thrown_fall', info.run, tick, 8)) {
      const A = buildStudentAsk({ ...a, me: { ...a.me, thrown: false } }, a.me.name);
      const B = buildStudentAsk({ ...a, me: { ...a.me, thrown: true } }, a.me.name);
      const ruledOut = ['stay_down'];
      if ('stay_down' in A.options && 'flip_up' in A.options && A.state.me.thrown === undefined && B.state.me.thrown === true
          && !(A.state.danger ?? []).length) {
        const check = auditPair('thrown_fall', A, B, ruledOut, profile);
        if (check.ok) {
          recordCollected(split, 'thrown_fall', info.run, tick, {
            family: 'thrown_fall', id, run: info.run, names,
            ruled_out: ruledOut, bad_side: 'B',
            why: `A fall we can flip out of (frame ${a.me.frame}), nothing in danger. In B state.me.thrown is true (px.js A3 = +30 from a throw): staying down takes the landing damage, a flip upright skips it. In A it is a knock-down fall, which costs nothing on landing either way.`,
            A, B, diff: check.diff,
          }, prioBase, { source });
        }
      }
    }

    const realLow = typeof a.me.hp === 'number' && a.me.hp >= 60 && a.me.hp <= 145;
    if ((HAS_SPLIT || split === 'dev') && a.me.name === 'Louis' && myStand && !a.held
        && t0.onScreen !== false && takesCombo(framesFor(a.me.id), a.me.frame, 'ja')
        && canCollect(split, 'louis_armour_hp', info.run, tick, 25, realLow)) {
      // Chair 12-12 D7: both HP values are observed in this run for Louis,
      // with receipts. A (no transform) at/above 150, B (transforms) below.
      const lvals = runVals.get('Louis') ?? [];
      // Spread from 155 to full HP, 50 HP a slice, least filled first (F64: 51 of 57 pairs stood at 150-199, 153 of his 177 wrong
      // picks at 300 or more).
      const slice = (v) => `${split}:${Math.min(6, Math.floor((v - 150) / 50))}`;
      const obsAbove = (() => {
        let best = null, fewest = Infinity;
        for (const v of [...(Number.isFinite(a.me.hp) ? [{ hp: a.me.hp, tick }] : []), ...lvals]) {
          if (v.hp < 150 + HP_MARGIN) continue;
          const have = louisSlices.get(slice(v.hp)) ?? 0;
          if (have < fewest) { fewest = have; best = v; }
        }
        return best;
      })();
      const obsBelow = (() => {
        if (realLow) return { hp: a.me.hp, tick };
        let best = null;
        for (const v of lvals) {
          if (v.hp < 60 || v.hp > 150 - HP_MARGIN) continue;
          if (!best || v.hp > best.hp) best = v;
        }
        return best;
      })();
      if (!obsAbove) { recordDrop('louis_armour_hp', 'no_observed_hp_above'); }
      else if (!obsBelow) { recordDrop('louis_armour_hp', 'no_observed_hp_below'); }
      else {
      const hpA = obsAbove.hp, hpB = obsBelow.hp;
      gridIdx++;
      const A = buildStudentAsk({ ...a, me: { ...a.me, hp: hpA } }, 'Louis');
      const B = buildStudentAsk({ ...a, me: { ...a.me, hp: hpB } }, 'Louis');
      const ruledOut = ['special_transform'];
      // Louis's line is 150 HP: transform works below, does nothing at/above
      // (owner 12-11 rule 2c, shared helper; both values observed in-run).
      if (!marginOk('hp', hpB, 150, hpA)) recordDrop('louis_armour_hp', 'hp_inside_margin');
      else if ('special_transform' in A.options && 'special_transform' in B.options) {
        const check = auditPair('louis_armour_hp', A, B, ruledOut, profile);
        if (check.ok) {
          louisSlices.set(slice(hpA), (louisSlices.get(slice(hpA)) ?? 0) + 1);
          recordCollected(split, 'louis_armour_hp', info.run, tick, {
            family: 'louis_armour_hp', id, run: info.run, names,
            ruled_out: ruledOut, bad_side: 'A', real_b: realLow,
            margin: marginReceipt('hp', 150, hpB, hpA),
            value_receipts: { fails: `${info.run}/${obsAbove.tick}`, works: `${info.run}/${obsBelow.tick}` },
            why: `In px.js (state 9995), Louis's armour_off transform (D+J+A -> LouisEX) only triggers strictly below 150 HP: at observed ${hpA} HP in A (from ${info.run}/${obsAbove.tick}) it does nothing, while at observed ${hpB} HP in B (from ${info.run}/${obsBelow.tick}) it transforms Louis into LouisEX.`,
            A, B, diff: check.diff,
          }, realLow ? -1 : prioBase, { source });
        }
      }
      }
    }
  }
}

function selectDiverse(candidates, limit) {
  if (limit <= 0) return [];
  const byPrio = new Map();
  for (const c of candidates) {
    const p = c._priority ?? 0;
    if (!byPrio.has(p)) byPrio.set(p, []);
    byPrio.get(p).push(c);
  }
  const ordered = [...byPrio.keys()].sort((a, b) => a - b).flatMap((p) => shuffle(byPrio.get(p)));

  const picked = [];
  const usedIds = new Set();
  const perRun = new Map();
  const perMatchup = new Map();
  const ticksByRun = new Map();

  const tiers = [
    ordered.filter((c) => (c._priority ?? 0) < 0),
    ordered.filter((c) => (c._priority ?? 0) >= 0 && (c._priority ?? 0) < 5),
    ordered.filter((c) => (c._priority ?? 0) >= 5),
  ].filter((t) => t.length > 0);

  const passes = [
    [1, 40, 6],
    [1, 15, limit],
    [2, 35, 12],
    [2, 15, limit],
    [3, 25, limit],
    [4, 20, limit],
    [MAX_PER_RUN, 10, limit],
    [MAX_PER_RUN, 1, limit],
  ];

  for (const tier of tiers) {
    const real = (tier[0]._priority ?? 0) < 0;
    for (const [maxRun, minTickGap, maxMatchup] of real ? [[Infinity, 25, limit]] : passes) {
      for (const c of tier) {
        if (picked.length >= limit) break;
        if (usedIds.has(c.id)) continue;
        if ((perRun.get(c.run) ?? 0) >= maxRun) continue;
        const mu = `${c.names.me}_vs_${c.names.threats[0]}`;
        if ((perMatchup.get(mu) ?? 0) >= maxMatchup) continue;
        const ts = ticksByRun.get(c.run) ?? [];
        if (ts.some((t) => Math.abs(t - c._tick) < minTickGap)) continue;
        usedIds.add(c.id);
        picked.push(c);
        perRun.set(c.run, (perRun.get(c.run) ?? 0) + 1);
        perMatchup.set(mu, (perMatchup.get(mu) ?? 0) + 1);
        ts.push(c._tick);
        ticksByRun.set(c.run, ts);
      }
    }
  }

  return picked;
}

const selected = { train: {}, dev: {} };
for (const split of ['train', 'dev']) {
  for (const fam of FAMILIES) {
    selected[split][fam] = selectDiverse(pools[split][fam], TARGETS[fam][split]);
  }
}

const stripMeta = ({ _tick, _priority, _meta, ...row }) => row;
const trainOutRows = FAMILIES.flatMap((f) => selected.train[f]).map(stripMeta);
const devOutRows = FAMILIES.flatMap((f) => selected.dev[f]).map(stripMeta);

const usedTrainRuns = new Set(trainOutRows.map((r) => r.run));
const usedDevRuns = new Set(devOutRows.map((r) => r.run));

const overlapTrainDev = [...usedTrainRuns].filter((r) => usedDevRuns.has(r));
const trainAfterCutoff = HAS_SPLIT ? [] : [...usedTrainRuns].filter((r) => r >= TRAIN_CUTOFF);

const perRunCapViolations = [];
for (const [splitName, byFam] of [['train', selected.train], ['dev', selected.dev]]) {
  for (const [fam, list] of Object.entries(byFam)) {
    const counts = new Map();
    for (const r of list) if (!r.real_b) counts.set(r.run, (counts.get(r.run) ?? 0) + 1);
    for (const [run, n] of counts) {
      if (n > MAX_PER_RUN) perRunCapViolations.push({ split: splitName, fam, run, n });
    }
  }
}

const heldOutInTrain = HAS_SPLIT ? 0 : trainOutRows.filter((r) => r.family === 'sonata_lift' || r.family === 'louis_armour_hp').length;
const nonTaughtViolations = [...trainOutRows, ...devOutRows].filter(
  (r) => !TAUGHT.has(r.names.me) || !r.names.threats.every((n) => TAUGHT.has(n))
).length;

if (overlapTrainDev.length
    || trainAfterCutoff.length || perRunCapViolations.length || heldOutInTrain || nonTaughtViolations) {
  console.error('INTEGRITY CHECK FAILED:', JSON.stringify({
    overlapTrainDev, trainAfterCutoff,
    perRunCapViolations, heldOutInTrain, nonTaughtViolations,
  }, null, 2));
  process.exit(1);
}

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(TRAIN_OUT, trainOutRows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
writeFileSync(DEV_OUT, devOutRows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

const summarizeSplit = (list) => {
  const diffCounts = {};
  const runs = new Set();
  const matchups = new Set();
  const perRun = new Map();
  const sources = {};
  let naturalFalls = 0;
  for (const r of list) {
    runs.add(r.run);
    matchups.add(`${r.names.me}_vs_${r.names.threats[0]}`);
    perRun.set(r.run, (perRun.get(r.run) ?? 0) + 1);
    for (const p of r.diff) diffCounts[p] = (diffCounts[p] ?? 0) + 1;
    const src = r._meta?.source ?? 'arena';
    sources[src] = (sources[src] ?? 0) + 1;
    if (r._meta?.naturalFall) naturalFalls++;
  }
  const maxPerRunActual = perRun.size ? Math.max(...perRun.values()) : 0;
  return {
    pairs: list.length,
    distinctRuns: runs.size,
    distinctMatchups: matchups.size,
    maxPerRun: maxPerRunActual,
    ...(list.length && Object.keys(sources).some((k) => k !== 'arena') ? { sources } : {}),
    ...(naturalFalls > 0 ? { naturalFalls, normalizedFalls: list.length - naturalFalls } : {}),
    diffPathCounts: Object.fromEntries(Object.entries(diffCounts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))),
  };
};

const familyReport = {};
for (const fam of FAMILIES) {
  const combined = [...selected.train[fam], ...selected.dev[fam]];
  const combinedDiff = {};
  for (const r of combined) for (const p of r.diff) combinedDiff[p] = (combinedDiff[p] ?? 0) + 1;
  familyReport[fam] = {
    target: TARGETS[fam],
    train: summarizeSplit(selected.train[fam]),
    dev: summarizeSplit(selected.dev[fam]),
    poolSizes: { train: pools.train[fam].length, dev: pools.dev[fam].length },
    allowedDiffRationale: AUDIT_SPEC[fam].rationale,
    allDiffPathCounts: Object.fromEntries(Object.entries(combinedDiff).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))),
    droppedByAudit: auditDrops[fam],
    funnel: {
      train: { ...{ entered: 0, considered: 0, pooled: 0, drops: {} }, ...(funnels.train[fam] ?? {}), kept: selected.train[fam].length },
      dev: { ...{ entered: 0, considered: 0, pooled: 0, drops: {} }, ...(funnels.dev[fam] ?? {}), kept: selected.dev[fam].length },
    },
  };
}

const report = {
  outputs: { train: TRAIN_OUT, dev: DEV_OUT },
  totals: {
    trainPairs: trainOutRows.length,
    devPairs: devOutRows.length,
    trainDistinctRuns: usedTrainRuns.size,
    devDistinctRuns: usedDevRuns.size,
    scannedRuns,
    scannedTicks,
    totalDroppedByAudit: Object.values(auditDrops).reduce((s, x) => s + x.dropped, 0),
  },
  overlapChecks: {
    train_x_dev: overlapTrainDev.length,
    train_on_or_after_2026_11_22: trainAfterCutoff.length,
    held_out_in_train: heldOutInTrain,
    non_base_fighter_rows: nonTaughtViolations,
    per_run_cap_violations: perRunCapViolations.length,
  },
  families: familyReport,
};

writeFileSync(`${OUT_DIR}/report-flips.json`, JSON.stringify(report, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(report, null, 2));
