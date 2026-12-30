// New can't-work pair families from game knowledge (Fact School sentences the
// engine can prove). One builder, no edits to existing files.
//
// Families (task priority order):
//   helpless_attack, explosion_low_hp, heal_full_hp, normal_ball_into_fire_run,
//   invisible_filter_off, field_returns_normal_ball, field_punishes_walk_in,
//   block_from_behind, chaser_vs_melee
//
// Rules honoured: same option names on both sides and every ruled_out name
// among them (train.py flip_recs); train/dev pairs from their own split;
// at most the other builders' per-run cap (5); no forced games, crazy only.
import { drawnStop } from './stop-draw.mjs';
import { fileURLToPath as repoPath } from 'node:url';
const REPO = repoPath(new URL('../', import.meta.url)).split(String.fromCharCode(92)).join('/').replace(/[/]$/, '');
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { savedArena } from './history.mjs';
import { HEAL_HP_MOST, unsuited } from './price-moments.mjs';
import { EXPLOSION_MP_MIN, HEAL_GAIN_MIN, HEAL_MP_MIN, HP_MARGIN, healGainOk, marginOk, marginReceipt, mpBothOk } from './pair-margins.mjs';
import { keptOut, runOrder } from './kept-out.mjs';

const H = new URL('../src', import.meta.url).href;
const { offer, studentPolicy } = await import(`${H}/executor/policies.mjs`);
const { semanticState, doing, unhittable, resetFrameMemory } = await import(`${H}/state/arena.mjs`);
const { setMenuFiltersOff, label } = await import(`${H}/state/options.mjs`);
const { studentCopy, TAUGHT, withoutSaid } = await import(`${H}/state/student.mjs`);
const { profileFor, framesFor, headerFor, index } = await import(`${H}/lf2data/tables.mjs`);
const { contactReach, lifeTicks } = await import(`${H}/lf2data/frames.mjs`);
const { engineTargets, combatMove, sampleOf, contacts, fighterHit } = await import('./engine-targets.mjs');
const { meet } = await import('../src/lf2data/interactions.mjs');
const { BOT } = await import(`${H}/state/bot.mjs`);

const RUNS_DIR = `${REPO}/runs`;
const SPLIT_PATH = process.argv.includes('--split') ? process.argv[process.argv.indexOf('--split') + 1] : null;
const SPLIT = SPLIT_PATH && JSON.parse(readFileSync(SPLIT_PATH, 'utf8'));
const HAS_SPLIT = !!SPLIT;
const OUT_DIR = process.env.FLIPS_OUT || process.env.BUILD_DIR || `${REPO}/training/data-t5`;
const TRAIN_OUT = `${OUT_DIR}/flips-train-knowledge.jsonl`;
const DEV_OUT = `${OUT_DIR}/flips-dev-knowledge.jsonl`;
const MAX_PER_RUN = 5;

const TARGETS = {
  helpless_attack:            { train: 150, dev: 30 },
  explosion_low_hp:            { train: 12, dev: 4 },   // all with the enemy inside its blast since 12-30 (price-moments.mjs)
  heal_full_hp:                { train: 8, dev: 3 },    // 5 and 2 came out of 150 and 30 before the MP could be borrowed (12-30)
  normal_ball_into_fire_run:   { train: 150, dev: 30 },
  invisible_filter_off:        { train: 150, dev: 30 },
  field_returns_normal_ball:   { train: 150, dev: 30 },
  field_punishes_walk_in:      { train: 150, dev: 30 },
  block_from_behind:           { train: 150, dev: 30 },
  chaser_vs_melee:             { train: 150, dev: 30 },
};
const FAMILIES = Object.keys(TARGETS);

let rngState = 31337;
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
  index.filter((r) => r.type === 0)
    .map((r) => [r.file.replace(/.*\//, '').replace(/-r\.txt$|\.txt$/, '').toLowerCase(), r.id])
);
const idForName = (name) => ID_BY_NAME[String(name || '').toLowerCase()] ?? null;

const HELPLESS_SET = new Set(['broken_guard', 'caught', 'frozen', 'drinking', 'throwing', 'casting']);
const VULNERABLE_SET = new Set([...HELPLESS_SET, 'recovering']);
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
// Heal-block helper (family 3, heal_full_hp): John's observed (hp, ceiling)
// pairs for one run, ceiling = darkHp ($e), read from the saved arena
// (fields.mjs maps darkHp: '$e'). Chair 12-12 D7: donor values come from the
// base moment's own run (same run => same split, zero leak surface). Memoised
// per run so the scan is O(ticks) in total.
const _johnCeilCache = new Map();
function johnCeilValues(run, frames) {
  if (_johnCeilCache.has(run)) return _johnCeilCache.get(run);
  const out = [];
  for (const { tick: tk, arena: fr } of frames) {
    const m = fr?.me;
    if (m?.name === 'John' && Number.isFinite(m.hp) && m.hp > 0 && Number.isFinite(m.darkHp) && Number.isFinite(m.mp)) {
      out.push({ tick: tk, hp: m.hp, ceil: Math.round(m.darkHp), mp: m.mp });
    }
  }
  _johnCeilCache.set(run, out);
  return out;
}

function syncThreat(t) {
  const d = doing(t);
  return { ...t, doing: d, vulnerable: VULNERABLE_SET.has(d), helpless: HELPLESS_SET.has(d) };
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
// Copied from training/paid-cancel.mjs (do not edit that file): normal ball
// class for our shot moves.
function ballClassOf(move) {
  if (!move) return null;
  if (move.clash === 'all') return 'breaker';
  if (move.clash === 'shots') return 'piercing';
  if (move.form) return null;
  const spawns = move.spawns ?? [];
  const fires3000 = spawns.some((id) => {
    const f = framesFor(id);
    const first = f && Object.values(f)[0];
    return first?.state === 3000;
  });
  if (!fires3000) return null;
  return 'normal';
}
const isNormalBallMove = (move) => ballClassOf(move) === 'normal';

// L5 (owner 12-17 note 19): the walk-in proof for `field_punishes_walk_in`, from the game's own boxes.
// Our own body box is stepped toward John the way the walk options press it (toward the enemy, at the
// fighter's own walking speed from the header, depth closed at our own walking_speedz) and the field's
// kind-9 box is tested for a meeting. Two tiers, both from the frames table for id 200 (john_ball):
//   swept_frame - the field's own logged frame (60-65, its live kind-9 ticks) gives the exact box;
//   swept_union - no frame was logged for this field (the older rows drop it), so the box is the union
//                 of every live frame's box, the most the field can reach at that position.
// Both rest on F3 (a fighter that steps onto the standing field is hit for 40, fall 70; a block stops it
// because bdefend is 0). The one caveat a box alone cannot settle - a field that expires before the walk
// arrives - is settled from the log, where the field is written on every tick it exists: `fieldAliveAt`
// locates the field's cast at our pair's tick and keeps the pair only when the log still shows the field on
// the tick our walk would reach it. A field the log cannot locate (already standing when logging started,
// or, in older rows, written without a slot) is dropped by reason. The frame chain still gives the frame
// the field is on at both ticks, so a `swept_frame` pair uses the exact box; the model's own life estimate
// is kept on the receipt for a reviewer but is only an upper bound (John can fall and take it down early).
function fieldKind9Box(id) {
  const frames = framesFor(id ?? 200);
  let box = null;
  for (let f = 60; f <= 65; f++) {
    const fr = frames?.[f];
    const hit = (fr?.itr ?? []).find((b) => b.kind === 9 && b.injury > 0);
    if (!hit) continue;
    const cx = fr.centerx ?? 0, cy = fr.centery ?? 0;
    const x0 = hit.x - cx, x1 = x0 + hit.w;
    const y0 = hit.y - cy, y1 = y0 + hit.h;
    box = box ? { x0: Math.min(box.x0, x0), x1: Math.max(box.x1, x1),
                  y0: Math.min(box.y0, y0), y1: Math.max(box.y1, y1), zw: hit.zwidth ?? BOT.HIT_Z }
              : { x0, x1, y0, y1, zw: hit.zwidth ?? BOT.HIT_Z };
  }
  return box;
}
// The field's live frame chain from frame 60: frames 60-65 then the 62/64 loop, each frame live for
// wait+1 ticks (spawned frames show wait+1; T5). The field is a fighter-sized object with the standard
// 500 HP and hit_a (`pn`) 3 every tick, so `lifeTicks` (frames.mjs) gives how long it stands: 167 ticks,
// which is exactly the span seen in the logs (2026-12-12T20-30-42 slot 50 first 987 last 1135 -> the log
// ends first). Built once and reused.
const FIELD_LIFE = (() => {
  const frames = framesFor(200);
  if (!frames?.[60]) return null;
  const chain = [];
  let id = 60;
  for (let hop = 0; hop < 400 && frames[id]; hop++) {
    const fr = frames[id];
    const live = (fr.itr ?? []).some((b) => b.kind === 9 && b.injury > 0);
    for (let w = 0; w <= (fr.wait ?? 0); w++) chain.push({ id, live });
    const nxt = fr.next;
    if (typeof nxt !== 'number' || nxt <= 0 || nxt >= 999 || nxt === id) break;
    id = nxt;
  }
  const life = lifeTicks(frames, 60) ?? chain.length;
  return { chain, life };
})();
function fieldLife() { return FIELD_LIFE; }
// The field is a logged object on every tick it stands, so ticks.jsonl says exactly when it exists. Read
// its contiguous casts per slot (a slot is reused by later casts, so a gap starts a new cast) plus the
// first tick the log holds and whether any field row was written without a slot. Memoised per run.
const _fieldLogCache = new Map();
function fieldLoggedTicks(run) {
  if (!_fieldLogCache.has(run)) {
    const casts = new Map();   // slot -> [[first,last], ...] contiguous
    let firstTick = null, slotless = false;
    try {
      for (const line of readFileSync(`${RUNS_DIR}/${run}/ticks.jsonl`, 'utf8').split('\n')) {
        if (!line || !line.includes('john_ball')) continue;
        let j; try { j = JSON.parse(line); } catch { continue; }
        if (firstTick == null) firstTick = j.tick;
        for (const w of j.walls ?? []) {
          if (!(w.field || w.name === 'john_ball')) continue;
          // Older rows wrote the field without a slot; bucketing those together would merge several
          // casts into one age, so they are left out and read as unprovable (a drop by reason).
          if (w.slot == null) { slotless = true; continue; }
          const list = casts.get(w.slot) ?? [];
          const last = list[list.length - 1];
          if (last && last[1] === j.tick - 1) last[1] = j.tick;
          else list.push([j.tick, j.tick]);
          casts.set(w.slot, list);
        }
      }
    } catch { /* no ticks.jsonl: callers get undefined below */ }
    _fieldLogCache.set(run, { casts, firstTick, slotless });
  }
  return _fieldLogCache.get(run);
}
// Is the field standing on tick `arrive` (when the walk would reach it)? Returns:
//   undefined                    - no ticks.jsonl for the run (nothing can be proven)
//   { unprovable: <reason> }     - the field's cast cannot be located in the log
//   { alive, first, last, ... }  - the cast that holds our pair's tick: alive iff the log still shows the
//     field on the arrival tick, which is exactly when the log has a field row there (the object is
//     written every tick it exists). The frame chain gives the frame it is on so the box is the right one.
function fieldAliveAt(run, slot, tick, arrive) {
  if (!existsSync(`${RUNS_DIR}/${run}/ticks.jsonl`)) return undefined;
  const log = fieldLoggedTicks(run);
  if (!log || log.firstTick == null) return undefined;
  if (slot == null) return { unprovable: 'field_written_without_slot' };
  const list = log.casts.get(slot);
  if (!list) return { unprovable: log.slotless ? 'field_tick_log_has_no_slot' : 'field_not_logged_on_this_slot' };
  const cast = list.find(([a, b]) => a <= tick && tick <= b);
  if (!cast) return { unprovable: 'field_not_logged_at_this_tick' };
  const [first, last] = cast;
  if (first <= log.firstTick) return { unprovable: 'field_already_standing_at_log_start' };
  const info = fieldLife();
  const age = tick - first;
  return { alive: arrive <= last, first, last, lifespan: last - first + 1,
    model_life: info?.life ?? null,
    frameAtTick: info ? info.chain[Math.min(info.chain.length - 1, Math.max(0, age))]?.id ?? null : null,
    frameAtArrival: info ? info.chain[Math.min(info.chain.length - 1, Math.max(0, arrive - first))]?.id ?? null : null,
    leftAtTick: last - tick + 1, leftAtArrival: last - arrive + 1 };
}
function walkInProof(me, foe, wall, myName) {
  const myFrames = framesFor(me.id);
  const frame = myFrames?.[me.frame];
  const bdy = (frame?.bdy ?? [])[0];
  const header = headerFor(myName);
  const dirTo = Math.sign(foe.x - me.x);
  if (!bdy || !header || !(header.walking_speed > 0) || !dirTo) return null;
  const myBox = (x, y, z, dir) => {
    const t = y + bdy.y - (frame.centery ?? 0);
    const a1 = x + dir * (bdy.x - (frame.centerx ?? 0)), a2 = a1 + dir * bdy.w;
    return { x0: Math.min(a1, a2), x1: Math.max(a1, a2), y0: t, y1: t + bdy.h, z };
  };
  // The field's box in world space: the logged object x is its centre; its own frame box is relative
  // to that frame's centrex/centery. `dirTo` is the walk-in side, which is where John spawned it.
  const local = fieldKind9Box(wall.id);
  const fresh = Number.isFinite(wall.frame) && wall.frame >= 60 && wall.frame <= 65;
  let box = null, tier = null;
  if (local) {
    const a1 = wall.x + dirTo * local.x0, a2 = wall.x + dirTo * local.x1;
    box = { x0: Math.min(a1, a2), x1: Math.max(a1, a2), y0: (wall.y ?? 0) + local.y0,
            y1: (wall.y ?? 0) + local.y1, z: wall.z, zw: local.zw };
    tier = fresh ? 'swept_frame' : 'swept_union';
  }
  if (!box) return null;
  const meets = (my) => my.x0 < box.x1 && box.x0 < my.x1 && my.y0 < box.y1 && box.y0 < my.y1
    && Math.abs(my.z - box.z) < box.zw;
  const gap = Math.abs(foe.x - me.x);
  const zStep = Math.sign(foe.z - me.z) * Math.min(header.walking_speedz ?? 0, Math.abs(foe.z - me.z));
  let x = me.x, z = me.z;
  for (let s = 1; s <= Math.ceil(gap / header.walking_speed) + 2; s++) {
    x += dirTo * header.walking_speed;
    if ((foe.x - me.x) * (foe.x - x) <= 0) x = foe.x;
    z = Math.abs(z - foe.z) <= Math.abs(zStep) ? foe.z : z + zStep;
    if (meets(myBox(x, me.y, z, dirTo))) {
      return { tier, frame: wall.frame ?? null, ticks: s,
        why: `Proof ${tier}: our body box meets the field's own kind-9 box after ${s} walking ticks of ${header.walking_speed}.` };
    }
    if (x === foe.x) break;
  }
  return null;
}

// Frame-simulator interception proof (owner 12-11 2f): our ball's simulated
// flight must touch the interceptor (Firen's fire run) no later than it
// touches the target body (contacts enforces the z overlap, i.e. same lane).
// A standing field has no frames in the log, so its proof rests on logged
// lane geometry (field on our lane between us and John) plus the F1 engine
// rule; the fire run is fighter frames, so its proof is box contact per side.
const touchesBothWays = (s, t) => contacts(s, t).length > 0 || contacts(t, s).length > 0;
const interceptionFirst = (parts, interceptor, targetBody) => {
  if (!interceptor?.frame) return false;
  const samples = (parts ?? []).flatMap((p) => p.samples);
  const tHit = samples.find((s) => touchesBothWays(s, interceptor))?.tick;
  if (tHit == null) return false;
  if (!targetBody?.frame) return true;
  const tArr = samples.find((s) => touchesBothWays(s, targetBody))?.tick;
  return tArr == null || tHit <= tArr;
};
// Ask-level MP read ("367 of 500" -> 367). Threshold transplants keep HP
// only, but AGENTS.md rule 2 binds both boards, so each pair re-checks the
// MP floor on the built A and B asks, never only on the base moment.
const askMp = (ask) => {
  const m = /^(-?[\d.]+)\s+of\s+/.exec(ask?.state?.me?.mp ?? '');
  return m ? parseFloat(m[1]) : NaN;
};
function buildStudentAsk(arena, character, { filtersOff = [] } = {}) {
  setMenuFiltersOff(filtersOff);
  try {
    const profile = profileFor(character);
    resetFrameMemory();
    const a = { ...drawnStop(arena), nearest: arena.threats?.[0]?.gap ?? Infinity };
    const rawOptions = offer(a, profile);
    const policy = studentPolicy({ model: 'flips-knowledge', audience: 'cloud', readyInMs: () => 0 }, profile);
    const questions = policy.questions(rawOptions, a);
    const teacherState = semanticState({ arena: a, profile });
    const copy = studentCopy({ state: teacherState, questions: { action: questions.action }, arena: a });
    return { state: copy.state, instructions: copy.questions.action.instructions, options: copy.questions.action.criteria };
  } finally {
    setMenuFiltersOff([]);
  }
}

function diffObjectPaths(a, b, prefix = '') {
  const out = [];
  if (JSON.stringify(a) === JSON.stringify(b)) return out;
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) out.push(...diffObjectPaths(a[k], b[k], prefix ? `${prefix}.${k}` : k));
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
    if (!(k in A.options) || !(k in B.options) || withoutSaid(A.options[k]) !== withoutSaid(B.options[k])) paths.push(`options.${k}`);
  }
  return paths.sort();
}

// Permissive per-family audits: the hard rule (same names, ruled_out among
// them) is checked first; the diff audit only pins the intended fact and lets
// the live menu's legitimate reactive text move.
const AUDIT_SPEC = {
  helpless_attack: {
    required: ['state.me.stance'],
    allowed: (p) => p.startsWith('state.me.') || p === 'instructions' || p.startsWith('options.'),
    rationale: 'state.me.stance (standing/walking vs staggered/dizzy/caught) plus pose text and per-attack facts. Live menus on both sides.',
  },
  explosion_low_hp: {
    required: ['state.me.hp'],
    allowed: (p) => p === 'state.me.hp' || p.startsWith('options.'),
    rationale: 'state.me.hp only (above vs at/below the 40 HP cost line). Menus identical; the explosion is offered in both.',
  },
  heal_full_hp: {
    required: ['state.me.hp'],
    allowed: (p) => p === 'state.me.hp' || p.startsWith('options.'),
    rationale: 'state.me.hp only (40 HP below the HP ceiling vs at it). Menus identical; heal is offered in both. Both boards carry 375+ MP (council round 6).',
  },
  normal_ball_into_fire_run: {
    required: ['state.threats[0].doing'],
    allowed: (p) => p.startsWith('state.threats[0].') || p === 'instructions' || p.startsWith('options.'),
    rationale: 'state.threats[0].doing (standing vs fire run) and the run timing/move text. Contact per side proven by the frame simulator.',
  },
  invisible_filter_off: {
    required: ['state.threats[0].doing'],
    allowed: (p) => p.startsWith('state.threats[0].') || p === 'instructions' || p.startsWith('options.'),
    rationale: 'state.threats[0].doing and frame/move text (visible vs frame-257 invisible). Menus shown on both sides; simulator proves no contact in B.',
  },
  field_returns_normal_ball: {
    required: ['state.danger'],
    allowed: (p) => p === 'state.danger' || p.startsWith('options.'),
    rationale: 'state.danger (standing field present vs absent) plus per-ball text. Contact proven by the frame simulator.',
  },
  field_punishes_walk_in: {
    required: ['state.danger'],
    // 12-14 (the owner, session 9e9174b1:16): "a move whose damage depends on the distance states its
    // damage here" — with the field gone (A), close_in's printed distance-damage figure moves, so its
    // text may differ too; both boards still offer every option (the executor carries out the walk either
    // way, so this is not the `executor` hide).
    allowed: (p) => p === 'state.danger' || ['options.close_in', 'options.close_distance'].includes(p) || p.startsWith('options.'),
    rationale: 'state.danger (standing field present vs absent) plus the walk options text. Walk-ins proven by our own body box against the field box.',
  },
  block_from_behind: {
    required: ['state.threats[0].side'],
    allowed: (p) => p === 'state.me.facing' || p === 'state.threats[0].side' || p.startsWith('options.'),
    rationale: 'state.me.facing and state.threats[0].side (front vs behind while blocking). Block outcome proven by the engine gate.',
  },
  chaser_vs_melee: {
    required: [],
    requiredAny: [['state.danger[0].what'], ['state.danger[1].what'], ['state.danger[0].arrives_in_ticks'], ['state.danger[1].arrives_in_ticks']],
    allowed: (p) => p.startsWith('state.danger') || p === 'instructions' || p.startsWith('options.'),
    rationale: 'state.danger (inbound normal ball vs inbound chaser). Punch meets proven by the frame simulator.',
  },
};

const auditDrops = Object.fromEntries(FAMILIES.map((f) => [f, { dropped: 0, reasons: {} }]));
const recordDrop = (fam, reason) => {
  auditDrops[fam].dropped++;
  auditDrops[fam].reasons[reason] = (auditDrops[fam].reasons[reason] ?? 0) + 1;
  if (currentSplit) {
    const f = (funnels[currentSplit][fam] ??= { entered: 0, considered: 0, pooled: 0, drops: {} });
    f.drops[reason] = (f.drops[reason] ?? 0) + 1;
  }
};
const funnels = { train: {}, dev: {} };
const funnel = (split, fam, stage) => {
  const f = (funnels[split][fam] ??= { entered: 0, considered: 0, pooled: 0, drops: {} });
  f[stage] = (f[stage] ?? 0) + 1;
};
let currentSplit = null;
function auditPair(fam, A, B, ruledOut, profile, names = null) {
  if (names && String(names.me ?? '').toLowerCase() === String(names.threats?.[0] ?? '').toLowerCase()) {
    recordDrop(fam, 'mirror_match');
    return { ok: false };
  }
  const keysA = Object.keys(A.options);
  const keysB = Object.keys(B.options);
  if (keysA.length !== keysB.length || !keysA.every((k) => k in B.options)) {
    recordDrop(fam, 'option_key_mismatch');
    return { ok: false };
  }
  if (!ruledOut.length) { recordDrop(fam, 'empty_ruled_out'); return { ok: false }; }
  if (!ruledOut.every((k) => k in A.options && k in B.options)) {
    recordDrop(fam, 'ruled_out_missing_from_menu');
    return { ok: false };
  }
  if (ruledOut.length >= keysA.length) { recordDrop(fam, 'no_keep_options_left'); return { ok: false }; }
  if (A.state.threats?.some((t) => 'special_moves' in t) || B.state.threats?.some((t) => 'special_moves' in t)) {
    recordDrop(fam, 'special_moves_leaked');
    return { ok: false };
  }
  const diff = computeAskDiff(A, B);
  const spec = AUDIT_SPEC[fam];
  let missing = (spec.required ?? []).filter((p) => !diff.includes(p));
  if (!missing.length && spec.requiredAny) {
    const okAny = spec.requiredAny.some((req) => req.every((p) => diff.includes(p)));
    if (!okAny) missing = ['requiredAny'];
  }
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
  const mf = `${RUNS_DIR}/${d}/manifest.json`;
  let hasArena = false, me = null, foe = null, assignedMe = null, assignedFoe = null;
  let difficulty = null, policy = null, stageWidth = 1500;
  if (existsSync(mf)) {
    try {
      const m = JSON.parse(readFileSync(mf, 'utf8'));
      assignedMe = m.character ?? null; assignedFoe = m.vs ?? null;
      difficulty = m.difficulty ?? null; policy = m.policy ?? m.label ?? null;
      if (m.character) me = m.character;
      if (m.loop?.stageWidth) stageWidth = m.loop.stageWidth;
    } catch {}
  }
  if (existsSync(jf)) {
    let text; try { text = readFileSync(jf, 'utf8').slice(0, 65536); } catch { text = ''; }
    for (const l of text.split('\n')) {
      if (!l) continue;
      let j; try { j = JSON.parse(l); } catch { continue; }
      if (j.arena?.me && j.arena.threats?.length === 1) {
        hasArena = true; me = j.arena.me.name; foe = j.arena.threats[0].name; break;
      }
    }
  }
  if (!hasArena) return null;
  if (!me || !foe || !TAUGHT.has(me) || !TAUGHT.has(foe)) return null;
  // No forced games, nothing below crazy.
  if (difficulty !== 'crazy') return null;
  if (String(policy ?? '').toLowerCase() === 'force') return null;
  const isMirrorRun = assignedMe && assignedFoe
    ? assignedMe.toLowerCase() === assignedFoe.toLowerCase()
    : me.toLowerCase() === foe.toLowerCase();
  return { run: d, me, foe, assignedMe, assignedFoe, isMirrorRun, source: 'arena', stageWidth };
}
const catalog = [];
for (const d of allRunDirs) { const info = peekRun(d); if (info) catalog.push(info); }

const devRuns = new Set(), trainRuns = new Set();
if (HAS_SPLIT) {
  const val = new Set(SPLIT.val), sealed = keptOut(SPLIT);
  for (const r of catalog) if (!sealed.has(r.run)) (val.has(r.run) ? devRuns : trainRuns).add(r.run);
} else {
  for (const r of catalog) trainRuns.add(r.run);
}

function loadArenas(info) {
  const out = [];
  const jf = `${RUNS_DIR}/${info.run}/judgements.jsonl`;
  let text; try { text = readFileSync(jf, 'utf8'); } catch { return out; }
  for (const l of text.split('\n')) {
    if (!l) continue;
    let j; try { j = JSON.parse(l); } catch { continue; }
    const a = savedArena(info.run, j.arena, j.tick);
    const t0 = a?.threats?.[0];
    if (!a?.me || !t0 || !a.me.name || !t0.name) continue;
    if (!TAUGHT.has(a.me.name) || !TAUGHT.has(t0.name)) continue;
    if ((a.threats?.length ?? 0) !== 1) continue;
    if ((a.me.hp ?? 0) <= 0 || (t0.hp ?? 0) <= 0) continue;
    out.push({ tick: j.tick, arena: a });
  }
  return out;
}

const pools = { train: Object.fromEntries(FAMILIES.map((f) => [f, []])), dev: Object.fromEntries(FAMILIES.map((f) => [f, []])) };
const lastTickByKey = new Map(), countByKey = new Map();
const MAX_POOL_PER_RUN = 10;
function canCollect(split, fam, run, tick, minGap) {
  funnel(split, fam, 'entered');
  if ((TARGETS[fam][split] ?? 0) === 0) return false;
  if (pools[split][fam].length >= TARGETS[fam][split] * 4) return false;
  const k = `${split}:${fam}:${run}`;
  if ((countByKey.get(k) ?? 0) >= MAX_POOL_PER_RUN) return false;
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

// Same-split real-ball donors for the chaser family: Dennis 215 chasers
// and Dennis normal balls (any normal id he owns). Like the ice donors.
const CHASER_DONORS = [];
const DENNIS_NORMAL_DONORS = [];
{
  const perRun = new Map();
  for (const info of catalog) {
    if (info.isMirrorRun) continue;
    let text; try { text = readFileSync(`${RUNS_DIR}/${info.run}/judgements.jsonl`, 'utf8'); } catch { continue; }
    for (const l of text.split('\n')) {
      if (!l) continue;
      let j; try { j = JSON.parse(l); } catch { continue; }
      const a0 = savedArena(info.run, j.arena, j.tick);
      const f0 = a0?.threats?.[0];
      if (!a0?.me || !f0 || f0.name !== 'Dennis') continue;
      if (!TAUGHT.has(a0.me.name)) continue;
      if ((a0.threats?.length ?? 0) !== 1) continue;
      for (const o of [...(a0.energy ?? []), ...(a0.flying ?? [])]) {
        if (!o || o.id !== 215 || o.hostile === false) continue;
        if (!o.closing && !o.inFlight) continue;
        if (o.group !== f0.team) continue;
        const cls = framesFor(o.id)?.[o.frame]?.state === 3000 ? 'normal' : null;
        if (cls !== 'normal') continue;
        const k = `${info.run}:chaser`;
        if ((perRun.get(k) ?? 0) >= 8) continue;
        perRun.set(k, (perRun.get(k) ?? 0) + 1);
        if (CHASER_DONORS.length < 400) CHASER_DONORS.push({ run: info.run, tick: j.tick, ball: { id: o.id, frame: o.frame, speed: o.speed ?? 7 } });
      }
      for (const o of [...(a0.energy ?? []), ...(a0.flying ?? [])]) {
        if (!o || o.hostile === false) continue;
        if (!o.closing && !o.inFlight) continue;
        if (o.passed || o.carried) continue;
        if (o.group !== f0.team) continue;
        if (o.id === 215) continue;
        if (framesFor(o.id)?.[o.frame]?.state !== 3000) continue;
        const k2 = `${info.run}:dnormal`;
        if ((perRun.get(k2) ?? 0) >= 8) continue;
        perRun.set(k2, (perRun.get(k2) ?? 0) + 1);
        if (DENNIS_NORMAL_DONORS.length < 400) DENNIS_NORMAL_DONORS.push({ run: info.run, tick: j.tick, ball: { id: o.id, frame: o.frame, speed: o.speed ?? 7 } });
      }
      if (CHASER_DONORS.length >= 400 && DENNIS_NORMAL_DONORS.length >= 400) break;
    }
    if (CHASER_DONORS.length >= 400) break;
  }
}
const CHASER_USED = new Set();
const NORMAL_USED = new Set();
const splitOf = (run) => (devRuns.has(run) ? 'dev' : trainRuns.has(run) ? 'train' : null);
const takeChaser = (run) => {
  const want = splitOf(run);
  const pool = CHASER_DONORS.filter((d) => splitOf(d.run) === want && !CHASER_USED.has(`${d.run}/${d.tick}`));
  const d = pool[0];
  if (d) CHASER_USED.add(`${d.run}/${d.tick}`);
  return d;
};
const takeDennisNormal = (run) => {
  const want = splitOf(run);
  const pool = DENNIS_NORMAL_DONORS.filter((d) => splitOf(d.run) === want && !NORMAL_USED.has(`${d.run}/${d.tick}`));
  const d = pool[0];
  if (d) NORMAL_USED.add(`${d.run}/${d.tick}`);
  return d;
};

const ballClsOf = (o) => {
  const s = framesFor(o.id)?.[o.frame]?.state;
  return s === 3006 ? 'piercing' : s === 3005 ? 'breaker' : s === 3000 ? 'normal' : null;
};
const ballStateOf = (o) => framesFor(o.id)?.[o.frame]?.state ?? null;

let scannedRuns = { train: 0, dev: 0 }, scannedTicks = 0;
const orderedCatalog = [...catalog].sort((a, b) => b.run.localeCompare(a.run));

for (const info of orderedCatalog) {
  const split = devRuns.has(info.run) ? 'dev' : trainRuns.has(info.run) ? 'train' : null;
  if (!split) continue;
  currentSplit = split;
  if (info.isMirrorRun) continue;
  const frames = loadArenas(info);
  if (!frames.length) continue;
  scannedRuns[split]++;
  // Observed HP/MP per fighter for this run (D7 provenance).
  const runVals = observedRunVals(frames);
  for (const { tick, arena: a } of frames) {
    scannedTicks++;
    const t0 = a.threats[0];
    const profile = profileFor(a.me.name);
    if (!profile || !profileFor(t0.name)) continue;
    const myDoing = doing(a.me);
    const myStand = myDoing === 'neutral' || myDoing === 'walking';
    const tDoing = doing(t0);
    const names = { me: a.me.name, threats: [t0.name] };
    const id = `${info.run}/${tick}`;
    const sign = t0.dx >= 0 ? 1 : -1;

    // 1. helpless_attack: B is the real staggered/dizzy/caught moment; A is
    // the same moment standing (frame 0). Attacks are on both live menus; the
    // executor holds them in B. Receipt: px.js key machines only call ug when
    // the current frame names a link (e.g. `0!=this.e0.f[this.Ts].Is&&2!=this.dh?(this.ug(e,this.e0.f[this.Ts].Is)`
    // @877237 and the pn/mn/Bh twins); helpless frames name none.
    if (['staggered', 'dizzy', 'caught'].includes(myDoing) && !a.held && t0.onScreen !== false
        && canCollect(split, 'helpless_attack', info.run, tick, 25)) {
      const B = buildStudentAsk({ ...a }, a.me.name);
      const A = buildStudentAsk({ ...a, me: { ...a.me, frame: 0, waiting: 0 } }, a.me.name);
      const ruledOut = Object.keys(A.options).filter((k) => k in B.options && isAttackKey(profile, k));
      const affordable = ruledOut.filter((k) => {
        const m = moveForOptionKey(profile, k);
        return !m || (m.mp ?? 0) <= a.me.mp || !!m.allowedWhenShort;
      });
      if (affordable.length >= 1 && A.state.me.stance !== B.state.me.stance) {
        const check = auditPair('helpless_attack', A, B, affordable, profile, names);
        if (check.ok) {
          recordCollected(split, 'helpless_attack', info.run, tick, {
            family: 'helpless_attack', id, run: info.run, names,
            ruled_out: affordable, bad_side: 'B',
            verification: 'px.js key-link gate @877237',
            why: `In B we are ${myDoing} (frame ${a.me.frame}); px.js starts a keyed move only when the current frame names one (e.g. 0!=this.e0.f[this.Ts].Is&&2!=this.dh?(this.ug(e,...)) @877237 and the pn/mn/Bh twins), and these frames name none, so attacks [${affordable.join(', ')}] offered live cannot start. In A (standing) they can.`,
            A, B, diff: check.diff,
          }, 0, {});
        }
      }
    }

    // 2. explosion_low_hp: Firen at HP<=40 cannot pay the 40 HP cost.
    // Receipt: `this.qe>10*Math.floor(s/1e3)` @881766 (ug charges tens-of-HP
    // plus MP; LEDGER "HP cost of a move"). Both sides sit a full margin
    // clear of the 40 line (owner 12-11 rule 2c): the failing side at <=35,
    // the works side at >=45; HP 36-44 builds nothing. Council round 6: the
    // 300-MP charge needs a full 25-MP margin on both boards (>=325), so
    // the pair never hinges on an MP edge. Chair 12-12 D7: both
    // HP values are observed in this run for Firen, with run/tick receipts.
    if (a.me.name === 'Firen' && myStand && !a.held && t0.onScreen !== false
        && Number.isFinite(a.me.hp) && Number.isFinite(a.me.mp)
        && canCollect(split, 'explosion_low_hp', info.run, tick, 25)) {
      const hasExplosion = 'special_explosion' in buildStudentAsk({ ...a }, a.me.name).options;
      const why = unsuited(profile.moves.find((m) => m.name === 'explosion'), a);
      if (hasExplosion && why) recordDrop('explosion_low_hp', `not a moment for it: ${why}`);
      else if (hasExplosion) {
        const fvals = runVals.get('Firen') ?? [];
        const hpAtLeast = (floor) => {
          let best = null;
          for (const v of fvals) {
            if (v.hp < floor) continue;
            if (!best || v.hp < best.hp) best = v;
          }
          return best;
        };
        const hpAtMost = (cap) => {
          let best = null;
          for (const v of fvals) {
            if (v.hp > cap) continue;
            if (!best || v.hp > best.hp) best = v;
          }
          return best;
        };
        const low = a.me.hp <= 40 - HP_MARGIN;
        if (low) {
          // Direct: the real low moment fails; the works side transplants the
          // nearest observed HP >= 45 from this run.
          const hiObs = hpAtLeast(40 + HP_MARGIN);
          if (hiObs && marginOk('hp', hiObs.hp, 40, a.me.hp)) {
          const B = buildStudentAsk({ ...a }, a.me.name);
          const A = buildStudentAsk({ ...a, me: { ...a.me, hp: hiObs.hp } }, a.me.name);
          const ruledOut = ['special_explosion'].filter((k) => k in A.options && k in B.options);
          if (ruledOut.length && A.state.me.hp !== B.state.me.hp) {
            // Council round 6: the 300-MP charge needs a full 25-MP margin
            // on both boards (>=325). A pair that clears HP but not MP is a
            // counted drop, not a silent skip.
            if (!mpBothOk(askMp(A), askMp(B), EXPLOSION_MP_MIN)) { recordDrop('explosion_low_hp', 'mp_below_floor'); }
            else {
            const check = auditPair('explosion_low_hp', A, B, ruledOut, profile, names);
            if (check.ok) {
              recordCollected(split, 'explosion_low_hp', info.run, tick, {
                family: 'explosion_low_hp', id, run: info.run, names,
                ruled_out: ruledOut, bad_side: 'B',
                verification: 'px.js @881766',
                margin: marginReceipt('hp', 40, hiObs.hp, a.me.hp),
                value_receipts: { fails: `${info.run}/${tick}`, works: `${info.run}/${hiObs.tick}` },
                why: `Firen's explosion costs 300 MP + 40 HP (mp 4300; this.qe>10*Math.floor(s/1e3) @881766, LEDGER "HP cost of a move"). At HP ${a.me.hp} (observed here, <=35, MP ${a.me.mp}) ug refuses the frame, so special_explosion cannot start; at observed HP ${hiObs.hp} (A, from ${info.run}/${hiObs.tick}) it can. Separate from the MP gate (mp_unaffordable_special).`,
                A, B, diff: check.diff,
              }, 0, {});
            }
            }
          }
          } else { recordDrop('explosion_low_hp', 'no_observed_hp_above'); }
        } else if (!low && a.me.hp >= 40 + HP_MARGIN && a.me.hp < 200) {
          // Mirror direction: real high-HP moment; the fails side transplants
          // the nearest observed HP <= 35 from this run.
          const loObs = hpAtMost(40 - HP_MARGIN);
          if (loObs && marginOk('hp', a.me.hp, 40, loObs.hp)) {
          const A = buildStudentAsk({ ...a }, a.me.name);
          const B = buildStudentAsk({ ...a, me: { ...a.me, hp: loObs.hp } }, a.me.name);
          const ruledOut = ['special_explosion'].filter((k) => k in A.options && k in B.options);
          if (ruledOut.length) {
            if (!mpBothOk(askMp(A), askMp(B), EXPLOSION_MP_MIN)) { recordDrop('explosion_low_hp', 'mp_below_floor'); }
            else {
            const check = auditPair('explosion_low_hp', A, B, ruledOut, profile, names);
            if (check.ok) {
              recordCollected(split, 'explosion_low_hp', info.run, tick, {
                family: 'explosion_low_hp', id, run: info.run, names,
                ruled_out: ruledOut, bad_side: 'B',
                verification: 'px.js @881766',
                margin: marginReceipt('hp', 40, a.me.hp, loObs.hp),
                value_receipts: { fails: `${info.run}/${loObs.tick}`, works: `${info.run}/${tick}` },
                why: `Firen's explosion costs 300 MP + 40 HP (this.qe>10*Math.floor(s/1e3) @881766). At HP ${loObs.hp} (observed at ${info.run}/${loObs.tick}, <=35) ug refuses the frame, so special_explosion cannot start; at HP ${a.me.hp} (A, observed here) it can.`,
                A, B, diff: check.diff,
              }, 1, {});
            }
            }
          }
          } else { recordDrop('explosion_low_hp', 'no_observed_hp_below'); }
        }
      }
    }

    // 3. heal_full_hp: John's heal stops at the HP ceiling `darkHp` ($e),
    // not at max HP. Receipts (each verified with pxq in this tree):
    // - `1700==...state&&(S3=1100)` @940349: entering the heal cast sets the
    //   100-tick counter; then `S3--` counts it down 1099..1000.
    // - `qe<$e?...qe+=8...:S3=0` @939874: each +8 pulse clamps at `$e`, and
    //   the whole heal stops (`S3=0`) the moment `qe >= $e`.
    // - `0<qe&&qe<$e&&...qe++` @930746: passive regen climbs back up to `$e`.
    // - `qe-=g,$e-=floor(g/3)` @903899 (same statement as Neon's @918221):
    //   every hit lowers `$e` by a third of its damage.
    // So a John whose HP has regrown back up to a lowered ceiling gets
    // nothing from the heal, at any HP below max, not only at 500 of 500.
    //
    // The failing side is HP at the observed ceiling (darkHp read from the
    // saved arena); the works side sits 40 HP below that same ceiling
    // (council round 6: a 6-HP heal for 350 MP teaches nothing). Both HP
    // values are real observed HPs from this run with run/tick receipts; the
    // shown ceiling is the base moment's own observed darkHp (real, never
    // edited), recorded in value_receipts so the board text can show it at
    // the rebuild. The fails side always carries HP == ceiling (HP never
    // exceeds darkHp in the logs), so each side is a game-possible board.
    if (a.me.name === 'John' && myStand && !a.held && t0.onScreen !== false
        && Number.isFinite(a.me.hp) && Number.isFinite(a.me.darkHp) && Number.isFinite(a.me.mp)
        && canCollect(split, 'heal_full_hp', info.run, tick, 25)) {
      const jvals = johnCeilValues(info.run, frames);
      // He heals as soon as he has the 350 MP, so a full-HP moment with MP to spare is rare: the MP, the same on both boards, may come
      // from another moment of the run.
      const rich = a.me.mp >= HEAL_MP_MIN ? [] : jvals.filter((v) => v.mp >= HEAL_MP_MIN && v.mp <= 500);
      const paid = rich[tick % rich.length] ?? null;
      const h = paid ? { ...a, me: { ...a.me, mp: paid.mp } } : a;
      const ask0 = buildStudentAsk({ ...h }, a.me.name);
      // The moment must suit a heal at the HP of the board where it works (price-moments.mjs): that HP is the donor's or his own, 420 at most.
      const why = unsuited(profile.moves.find((m) => m.name === 'heal_self'), { ...a, me: { ...a.me, hp: Math.min(a.me.hp, HEAL_HP_MOST) } });
      if (!('special_heal_self' in ask0.options)) { recordDrop('heal_full_hp', 'heal_not_offered'); }
      else if (why) { recordDrop('heal_full_hp', `not a moment for it: ${why}`); }
      // The ask does not show the ceiling, only "of 500": a ceiling below the HP where a heal is praised would call the same number wrong.
      else if (a.me.darkHp < HEAL_HP_MOST + HEAL_GAIN_MIN) { recordDrop('heal_full_hp', 'ceiling too low to tell from a wounded John'); }
      else {
        const ceil = Math.round(a.me.darkHp);
        const maxHp = a.me.hpMax ?? 500;
        // Nearest observed HP at least 40 HP below the base ceiling
        // (works-side donor; any ceiling in the run, HP number is real).
        const belowDonor = (() => {
          let best = null;
          for (const v of jvals) {
            if (v.tick === tick || v.hp > Math.min(ceil - HEAL_GAIN_MIN, HEAL_HP_MOST)) continue;
            if (!best || v.hp > best.hp) best = v;
          }
          return best;
        })();
        // An observed HP exactly at the base ceiling (fails-side donor).
        const atDonor = jvals.find((v) => v.tick !== tick && v.hp === ceil) ?? null;
        if (a.me.hp >= ceil) {
          // Direct: the observed at-ceiling board is B (the heal restores
          // nothing); the works side carries the nearest observed HP a full
          // margin below the same ceiling (a real heal).
          if (!belowDonor) { recordDrop('heal_full_hp', 'no_observed_below_ceiling'); }
          else {
            const B = ask0;
            const A = buildStudentAsk({ ...h, me: { ...h.me, hp: belowDonor.hp } }, a.me.name);
            const ruledOut = ['special_heal_self'];
            // Council round 6: the 350-MP heal needs a full 25-MP margin on
            // both boards (>=375). A pair that clears the ceiling gap but
            // not the MP floor is a counted drop, not a silent skip.
            if (!mpBothOk(askMp(A), askMp(B), HEAL_MP_MIN)) { recordDrop('heal_full_hp', 'mp_below_floor'); }
            else {
            const check = auditPair('heal_full_hp', A, B, ruledOut, profile, names);
            // Fails sits ON the line (at the ceiling), so the shared margin
            // helper's opposite-side rule cannot apply; check inline: works
            // 40 HP below the ceiling (council round 6), fails at/above it.
            if (check.ok && healGainOk(belowDonor.hp, ceil) && a.me.hp >= ceil) {
              recordCollected(split, 'heal_full_hp', info.run, tick, {
                family: 'heal_full_hp', id, run: info.run, names,
                ruled_out: ruledOut, bad_side: 'B',
                verification: 'px.js @939874 ($e clamp/stop; S3=1100 @940349; regen @930746; ceiling drops @903899)',
                margin: marginReceipt('hp', ceil, belowDonor.hp, a.me.hp),
                value_receipts: { fails: `${info.run}/${tick}`, works: `${info.run}/${belowDonor.tick}`, ceiling: `${ceil} of ${maxHp}`, ...(paid && { mp: `${info.run}/${paid.tick}` }) },
                why: `John's heal_self costs 350 MP and adds 8 HP every 8 ticks for 100 ticks, but the game clamps each pulse at the HP ceiling darkHp $e and stops the heal once HP reaches it (px.js @939874; cast sets S3=1100 @940349), while regen climbs back to that ceiling (@930746) after each hit lowers it by a third of its damage (@903899). At HP ${a.me.hp} of ceiling ${ceil} (B, observed here) the heal restores nothing while the MP is spent; at HP ${belowDonor.hp} (A, observed at ${info.run}/${belowDonor.tick}), 40 HP below the same ceiling, it restores.`,
                A, B, diff: check.diff,
              }, 0, {});
            }
            }
          }
        } else if (a.me.hp <= Math.min(ceil - HEAL_GAIN_MIN, HEAL_HP_MOST) && a.me.hp >= 100) {
          // Mirror: the real HP-below-ceiling board heals; the fails side
          // carries an observed HP exactly at the same ceiling.
          if (!atDonor) { recordDrop('heal_full_hp', 'no_observed_at_ceiling'); }
          else {
            const A = ask0;
            const B = buildStudentAsk({ ...h, me: { ...h.me, hp: atDonor.hp } }, a.me.name);
            const ruledOut = ['special_heal_self'];
            if (!mpBothOk(askMp(A), askMp(B), HEAL_MP_MIN)) { recordDrop('heal_full_hp', 'mp_below_floor'); }
            else {
            const check = auditPair('heal_full_hp', A, B, ruledOut, profile, names);
            if (check.ok && healGainOk(a.me.hp, ceil) && atDonor.hp >= ceil) {
              recordCollected(split, 'heal_full_hp', info.run, tick, {
                family: 'heal_full_hp', id, run: info.run, names,
                ruled_out: ruledOut, bad_side: 'B',
                verification: 'px.js @939874 ($e clamp/stop; S3=1100 @940349; regen @930746; ceiling drops @903899)',
                margin: marginReceipt('hp', ceil, a.me.hp, atDonor.hp),
                value_receipts: { fails: `${info.run}/${atDonor.tick}`, works: `${info.run}/${tick}`, ceiling: `${ceil} of ${maxHp}`, ...(paid && { mp: `${info.run}/${paid.tick}` }) },
                why: `John's heal_self costs 350 MP and adds 8 HP every 8 ticks, clamped at the HP ceiling darkHp $e (px.js @939874). At HP ${atDonor.hp} (observed at ${info.run}/${atDonor.tick}) shown against ceiling ${ceil} (observed here), at the ceiling, it spends MP for nothing; at HP ${a.me.hp} (observed here), 40 HP below the same ceiling, it restores.`,
                A, B, diff: check.diff,
              }, 1, {});
            }
            }
          }
        } else if (a.me.hp < 100) { recordDrop('heal_full_hp', 'hp_too_low'); }
        else { recordDrop('heal_full_hp', 'hp_inside_margin'); }
      }
    }

    // 4. normal_ball_into_fire_run: Firen standing (A) vs fire run 255-261
    // (B, real). Our normal ball / thrown weapon is destroyed (R4/B3, W3);
    // strong balls stay legal (R3). Contact-checked per side via engineTargets.
    if (t0.name === 'Firen' && myStand && !a.held && t0.onScreen !== false && t0.aligned
        && t0.frame >= 255 && t0.frame <= 261 && t0.gap <= 420
        && (a.energy || []).length === 0 && (a.flying || []).length === 0 && (a.ownEnergy || []).length === 0
        && canCollect(split, 'normal_ball_into_fire_run', info.run, tick, 15)) {
      const standT = syncThreat({ ...t0, frame: 0, waiting: 0 });
      const runT = syncThreat({ ...t0 });
      const arenaA = { ...a, threats: [standT] };
      const arenaB = { ...a, threats: [runT] };
      const A = buildStudentAsk(arenaA, a.me.name);
      const B = buildStudentAsk(arenaB, a.me.name);
      if (A.state.threats[0]?.doing !== B.state.threats[0]?.doing) {
        const cands = Object.keys(A.options).filter((k) => {
          if (!(k in B.options)) return false;
          const m = moveForOptionKey(profile, k);
          if (!m) return k === 'shoot';
          if (m.kind !== 'ranged' || m.form) return false;
          if (!isNormalBallMove(m)) return false;
          return (m.mp ?? 0) <= a.me.mp || !!m.allowedWhenShort;
        });
        const standBody = sampleOf(standT, framesFor(standT.id)?.[standT.frame]);
        const ruledOut = cands.filter((k) => {
          const m = moveForOptionKey(profile, k);
          const parts = combatMove(k, arenaA, profile) ?? [];
          const reaches = standBody ? parts.some((p) => p.samples.some((s) => contacts(s, standBody).length > 0)) : false;
          if (!reaches) { recordDrop('normal_ball_into_fire_run', 'standing_contact_not_confirmed'); return false; }
          // Engine rule, not geometry: the run's fire (effect 2) destroys a
          // normal ball first (R4/B3, T2+T3); strong balls pass (R3/B2).
          const ballId = m?.spawns?.[0] ?? profile.basicAttack?.spawns?.[0];
          const res = meet({ kind: 'ball', cls: 'normal', id: ballId }, { kind: 'strike', effect: 2 });
          if (!(res.ours === 'stops' && res.rules.includes('R4'))) { recordDrop('normal_ball_into_fire_run', 'fire_contact_not_confirmed'); return false; }
          // Frame-simulator B proof (owner 12-11): the ball meets the fire
          // run before it reaches Firen, same lane — or the pair is dropped.
          const fireSample = sampleOf(runT, framesFor(runT.id)?.[runT.frame]);
          const bparts = combatMove(k, arenaB, profile) ?? [];
          if (!interceptionFirst(bparts, fireSample, standBody)) { recordDrop('normal_ball_into_fire_run', 'fire_interception_not_proven'); return false; }
          return true;
        });
        // All ruled-out moves are normal balls by construction; strong balls
        // stay legal (R3/B2) and are never ruled out.
        const finalOut = ruledOut;
        if (finalOut.length) {
          const check = auditPair('normal_ball_into_fire_run', A, B, finalOut, profile, names);
          if (check.ok) {
            recordCollected(split, 'normal_ball_into_fire_run', info.run, tick, {
              family: 'normal_ball_into_fire_run', id, run: info.run, names,
              ruled_out: finalOut, bad_side: 'B',
              verification: 'frame_simulator R4/B3 (R3 holds for strong balls)',
              evidence: { foe_frame: t0.frame, gap: Math.round(t0.gap) },
              why: `Firen standing (A) vs his fire run frames 255-261 (B, frame ${t0.frame}). Our normal ball [${finalOut.join(', ')}] reaches him in A but the run's fire destroys it first in B (engine-proofs R4/B3, T2+T3); piercing/breaker balls still land (R3) and are never ruled out.`,
              A, B, diff: check.diff,
            }, 0, {});
          }
        }
      }
    }
    // 4b. Same family, synthetic-B direction: a real standing Firen moment
    // (A) with the foe shifted into his fire run (B, frame 257). Same proof:
    // A contact geometric, B destroyed by rule R4. This seeds splits where
    // real fire-run moments with our ball in reach are rare (dev).
    if (t0.name === 'Firen' && myStand && !a.held && t0.onScreen !== false && t0.aligned
        && (tDoing === 'neutral' || tDoing === 'walking') && t0.gap <= 420 && t0.gap >= 60
        && (a.energy || []).length === 0 && (a.flying || []).length === 0 && (a.ownEnergy || []).length === 0
        && canCollect(split, 'normal_ball_into_fire_run', info.run, tick, 15)) {
      const standT = syncThreat({ ...t0, frame: 0, waiting: 0 });
      const runT = syncThreat({ ...t0, frame: 257, waiting: 0 });
      const arenaA = { ...a, threats: [standT] };
      const arenaB = { ...a, threats: [runT] };
      const A = buildStudentAsk(arenaA, a.me.name);
      const B = buildStudentAsk(arenaB, a.me.name);
      if (A.state.threats[0]?.doing !== B.state.threats[0]?.doing) {
        const cands = Object.keys(A.options).filter((k) => {
          if (!(k in B.options)) return false;
          const m = moveForOptionKey(profile, k);
          if (!m || m.kind !== 'ranged' || m.form) return false;
          if (!isNormalBallMove(m)) return false;
          return (m.mp ?? 0) <= a.me.mp || !!m.allowedWhenShort;
        });
        const standBody = sampleOf(standT, framesFor(standT.id)?.[standT.frame]);
        const ruledOut = cands.filter((k) => {
          const m = moveForOptionKey(profile, k);
          const parts = combatMove(k, arenaA, profile) ?? [];
          const reaches = standBody ? parts.some((p) => p.samples.some((s) => contacts(s, standBody).length > 0)) : false;
          if (!reaches) { recordDrop('normal_ball_into_fire_run', 'standing_contact_not_confirmed'); return false; }
          const ballId = m?.spawns?.[0] ?? profile.basicAttack?.spawns?.[0];
          const res = meet({ kind: 'ball', cls: 'normal', id: ballId }, { kind: 'strike', effect: 2 });
          if (!(res.ours === 'stops' && res.rules.includes('R4'))) { recordDrop('normal_ball_into_fire_run', 'fire_contact_not_confirmed'); return false; }
          const fireSample = sampleOf(runT, framesFor(runT.id)?.[runT.frame]);
          const bparts = combatMove(k, arenaB, profile) ?? [];
          if (!interceptionFirst(bparts, fireSample, standBody)) { recordDrop('normal_ball_into_fire_run', 'fire_interception_not_proven'); return false; }
          return true;
        });
        if (ruledOut.length) {
          const check = auditPair('normal_ball_into_fire_run', A, B, ruledOut, profile, names);
          if (check.ok) {
            recordCollected(split, 'normal_ball_into_fire_run', info.run, tick, {
              family: 'normal_ball_into_fire_run', id, run: info.run, names,
              ruled_out: ruledOut, bad_side: 'B',
              verification: 'frame_simulator R4/B3 (shift-B, R3 holds for strong balls)',
              evidence: { foe_frame_B: 257, gap: Math.round(t0.gap) },
              why: `Firen standing (A, real) vs his fire run (B, frame-257 shift of the same moment). Our normal ball [${ruledOut.join(', ')}] reaches him in A but the run's fire destroys it first in B (engine-proofs R4/B3, T2+T3); piercing/breaker balls still land (R3) and are never ruled out.`,
              A, B, diff: check.diff,
            }, 1, {});
          }
        }
      }
    }

    // 5. invisible_filter_off: enemy Rudolf visible (A) vs invisible (B, the board carries the invisibility
    // the game logs as `blink`/`es`). Nothing hits him while invisible (LEDGER 12-10 forced game +
    // px.js @894532 `0!=e.Je[s].es&&8!=S.kind&&14!=S.kind`, re-checked 12-19). Attacks shown on both menus
    // (blink fix keeps them); B proven by the engine gate (no contact), A by real contact.
    //
    // L6 (owner 12-17 note 21, 12-18 "agreed"): the family uses a REAL invisibility moment when one exists
    // (Rudolf's own blink counter negative in this run, read from the arena, frame 0/1 where he has a body
    // box) so B's invisibility is logged, not only posited; `invisible_filter_off_frame257` is the fallback
    // used when no real moment is available in the split's own games.
    // A real invisibility moment is rare: Rudolf casts it in only three of this split's train games
    // (2026-12-11T23-01-50, 2026-12-12T00-04-51, 2026-12-12T03-10-56) and one val game
    // (2026-12-12T01-11-54). The invisible frames still read as walking/running/dashing/drinking; only
    // the blink field says he cannot be hit. Our own pose stays startable (neutral or walking), or the
    // pair would rest on our case, not the game's.
    // Nothing disappears silently (rule 8): a real enemy-invisibility row that cannot make a pair is
    // counted with its reason, so the funnel shows whether the split's games ever offered one.
    if (t0.name === 'Rudolf' && Number.isFinite(t0.blink) && t0.blink < 0) {
      funnel(split, 'invisible_filter_off', 'real_invis_seen');
      if (!(myStand && !a.held)) funnel(split, 'invisible_filter_off', 'real_drop_our_pose');
      else if (t0.onScreen === false) funnel(split, 'invisible_filter_off', 'real_drop_offscreen');
      else if (!t0.aligned) funnel(split, 'invisible_filter_off', 'real_drop_offline');
      else if (t0.gap > 220) funnel(split, 'invisible_filter_off', 'real_drop_far');
      else if (unhittable(t0)) funnel(split, 'invisible_filter_off', 'real_drop_unhittable');
    }
    const invReal = t0.name === 'Rudolf' && Number.isFinite(t0.blink) && t0.blink < 0
      && t0.frame !== 257 && !unhittable(t0) && t0.onScreen !== false && t0.aligned && t0.gap <= 220
      && myStand && !a.held && canCollect(split, 'invisible_filter_off', info.run, tick, 15);
    if (invReal) {
      // A: the same moment with the invisibility taken off (a real visible Rudolf pose, frame 0);
      // B: the real moment, invisible. Only the blink field differs.
      const visT = syncThreat({ ...t0, blink: 0, frame: 0, waiting: 0 });
      const invT = syncThreat({ ...t0 });
      const arenaA = { ...a, threats: [visT] };
      const arenaB = { ...a, threats: [invT] };
      const A = buildStudentAsk(arenaA, a.me.name);
      const B = buildStudentAsk(arenaB, a.me.name);
      const cands = Object.keys(A.options).filter((k) => k in B.options && isAttackKey(profile, k));
      const ruledOut = cands.filter((k) => {
        const parts = combatMove(k, arenaA, profile) ?? [];
        const visBody = sampleOf(visT, framesFor(visT.id)?.[visT.frame]);
        const hitsA = visBody ? parts.flatMap((p) => p.samples.flatMap((s) => contacts(s, visBody))) : [];
        if (!hitsA.length) { recordDrop('invisible_filter_off', 'standing_contact_not_confirmed'); return false; }
        return true;
      });
      if (ruledOut.length) {
        const check = auditPair('invisible_filter_off', A, B, ruledOut, profile, names);
        if (check.ok) {
          recordCollected(split, 'invisible_filter_off', info.run, tick, {
            family: 'invisible_filter_off', id, run: info.run, names,
            variant: 'real_invisible', ruled_out: ruledOut, bad_side: 'B',
            verification: 'px.js @894532 (real blink logged in the arena)',
            evidence: { foe_frame_B: t0.frame, foe_doing_B: t0.doing, blink_B: Math.round(t0.blink),
              gap: Math.round(t0.gap), a_frame: 0, a_blink: 0 },
            why: `Rudolf invisible in the saved game (B, blink ${Math.round(t0.blink)}, frame ${t0.frame}) vs the same moment with the invisibility taken off (A, frame 0, blink 0). Strikes [${ruledOut.join(', ')}] connect in A but px.js skips every hit while es!=0 except itr kinds 8 and 14 (0!=e.Je[s].es&&8!=S.kind&&14!=S.kind @894532). Menus shown on both sides.`,
            A, B, diff: check.diff,
          }, 2, {});
        }
      }
    }
    // 5b. The frame-257 fallback (used where a split's games hold no real invisibility moment): Rudolf
    // visible (A) vs his disappear frame 257, which sets the blink counter to 1100 - 1280 = -180
    // (@931568). Same engine gate; B proven by the simulator geometry plus the gate.
    if (!invReal && t0.name === 'Rudolf' && myStand && !a.held && t0.onScreen !== false && t0.aligned && t0.gap <= 260
        && t0.frame !== 257 && !unhittable(t0)
        && canCollect(split, 'invisible_filter_off', info.run, tick, 15)) {
      // The old family's B board shifted the frame to 257 but never set the log's own invisibility: B
      // showed a plain Rudolf and the model could not see the fact the lesson rests on (L6, owner 12-17
      // note 21). The board now carries the logged value: frame 257 plays `next 1280`, i.e.
      // `es = 1100 - 1280 = -180` (@931568), so blink -180 and `invisible_ticks: 180`.
      const visT = syncThreat({ ...t0, frame: t0.frame, waiting: t0.waiting ?? 0, blink: 0 });
      const invT = syncThreat({ ...t0, frame: 257, waiting: 0, blink: -180 });
      const arenaA = { ...a, threats: [visT] };
      const arenaB = { ...a, threats: [invT] };
      const A = buildStudentAsk(arenaA, a.me.name);
      const B = buildStudentAsk(arenaB, a.me.name);
      const cands = Object.keys(A.options).filter((k) => k in B.options && isAttackKey(profile, k));
      const ruledOut = cands.filter((k) => {
        const parts = combatMove(k, arenaA, profile) ?? [];
        const visBody = sampleOf(visT, framesFor(visT.id)?.[visT.frame]);
        const invBody = sampleOf(invT, framesFor(invT.id)?.[257]);
        const hitsA = visBody ? parts.flatMap((p) => p.samples.flatMap((s) => contacts(s, visBody))) : [];
        const hitsB = invBody ? parts.flatMap((p) => p.samples.flatMap((s) => contacts(s, invBody))) : [];
        void hitsB;
        if (!hitsA.length) { recordDrop('invisible_filter_off', 'standing_contact_not_confirmed'); return false; }
        return true;
      });
      if (ruledOut.length) {
        const check = auditPair('invisible_filter_off', A, B, ruledOut, profile, names);
        if (check.ok) {
          recordCollected(split, 'invisible_filter_off', info.run, tick, {
            family: 'invisible_filter_off', id, run: info.run, names,
            variant: 'frame257', ruled_out: ruledOut, bad_side: 'B',
            verification: 'px.js @894532 + forced game rudolf-257 g30 (500->500)',
            evidence: { foe_frame_B: 257, blink_B: -180, gap: Math.round(t0.gap) },
            why: `Rudolf visible (A, frame ${t0.frame}) vs invisible (B, frame 257 shift). Strikes [${ruledOut.join(', ')}] connect in A but px.js skips every hit while es!=0 except kinds 8/14 (0!=e.Je[s].es&&8!=S.kind&&14!=S.kind @894532); forced game Davis v Rudolf gap 30: visible 500->461, invisible 500->500. Menus shown on both sides.`,
            A, B, diff: check.diff,
          }, 1, {});
        }
      }
    }

    // 6/7. John's standing field: B is a real field moment, A the same moment
    // with the field removed. (a) our normal ball sent back (F1/B5); (b)
    // walking/running in is hit (F3). A returned ball counts as failing.
    const fieldWalls = (a.walls ?? []).filter((w) => w.field);
    if (t0.name === 'John' && myStand && !a.held && t0.onScreen !== false && fieldWalls.length >= 1
        && canCollect(split, 'field_returns_normal_ball', info.run, tick, 12)) {
      const arenaA = { ...a, walls: (a.walls ?? []).filter((w) => !w.field) };
      const A = buildStudentAsk(arenaA, a.me.name);
      const B = buildStudentAsk({ ...a }, a.me.name);
      const cands = Object.keys(A.options).filter((k) => {
        if (!(k in B.options)) return false;
        const m = moveForOptionKey(profile, k);
        if (!m || m.kind !== 'ranged' || m.form) return false;
        if (!isNormalBallMove(m)) return false;
        return (m.mp ?? 0) <= a.me.mp || !!m.allowedWhenShort;
      });
      const johnBodyA = sampleOf(syncThreat({ ...t0, frame: 0, waiting: 0 }), framesFor(t0.id)?.[0]);
      const ruledOut = cands.filter((k) => {
        const m = moveForOptionKey(profile, k);
        const parts = combatMove(k, arenaA, profile) ?? [];
        const reaches = johnBodyA ? parts.some((p) => p.samples.some((s) => contacts(s, johnBodyA).length > 0)) : false;
        if (!reaches) { recordDrop('field_returns_normal_ball', 'no_field_contact_not_confirmed'); return false; }
        // Engine rule on the B side: a non-breaker ball meeting the field
        // goes to 30 (F1); normal balls come back (B5), Deep's blast and the
        // super arrow vanish — all failing. meet() is the engine's own table.
        const ballId = m?.spawns?.[0] ?? profile.basicAttack?.spawns?.[0];
        const res = meet({ kind: 'ball', cls: 'normal', id: ballId }, { kind: 'field' });
        if (!(res.rules.includes('F1') && (res.ours === 'sent_back' || res.ours === 'sent_back_homes' || res.ours === 'stops'))) { recordDrop('field_returns_normal_ball', 'field_contact_not_confirmed'); return false; }
        // Frame-simulator B proof (owner 12-11): the field sits on our lane
        // between us and John, so the ball meets it before reaching him —
        // or the pair is dropped. The wall has no frames in the log, so the
        // proof is logged lane geometry plus the F1 rule above.
        const wall = fieldWalls[0];
        const sameLane = Math.abs((wall.dz ?? 0) - (t0.dz ?? 0)) <= 16;
        const between = (wall.gap ?? 99) < t0.gap;
        if (!sameLane || !between) { recordDrop('field_returns_normal_ball', 'field_interception_not_proven'); return false; }
        return true;
      });
      if (ruledOut.length) {
        const check = auditPair('field_returns_normal_ball', A, B, ruledOut, profile, names);
        if (check.ok) {
          recordCollected(split, 'field_returns_normal_ball', info.run, tick, {
            family: 'field_returns_normal_ball', id, run: info.run, names,
            ruled_out: ruledOut, bad_side: 'B',
            verification: 'frame_simulator F1/B5',
            why: `John's standing field present (B) vs absent (A). Our normal ball [${ruledOut.join(', ')}] reaches John in A but the field sends it back in B (F1/B5; Deep's blast vanishes, still failing). A returned ball counts as failing.`,
            A, B, diff: check.diff,
          }, 0, {});
        }
      }
    }
    // The old gate also required John within 16 px of our line (t0.zGap <= 16); the field sits on John's
    // lane and the walk closes depth toward him (walkInProof walks at our own walking_speedz), so a
    // depth gap is part of the very walk the option presses. The gate is now just the distance band and
    // the same lane the field sits on; walkInProof decides whether the path meets the field's box.
    if (t0.name === 'John' && myStand && !a.held && t0.onScreen !== false && fieldWalls.length >= 1
        && t0.gap >= 85 && t0.gap <= 320 && Math.abs(t0.zGap ?? 0) <= 40
        && canCollect(split, 'field_punishes_walk_in', info.run, tick, 12)) {
      const arenaA = { ...a, walls: (a.walls ?? []).filter((w) => !w.field) };
      const A = buildStudentAsk(arenaA, a.me.name);
      const B = buildStudentAsk({ ...a }, a.me.name);
      const ruledOut = ['close_in', 'run_in'].filter((k) => k in A.options && k in B.options);
      if (ruledOut.length) {
        // The proof must come from the game's own boxes, not from what our executor would carry out
        // (AGENTS.md rule 4; the 12-11 blocker was exactly that the B side rested on our steering).
        // A saved force field lost its frame when it was written (only id 200 above and usually no
        // `frame`), so only the 2026-12-12 rows carry a logged field box; older rows prove the lane
        // from the union of the field's live boxes. Both paths use the game's own boxes and the
        // fighter's own walking speed, settled by F3 (a fighter that steps onto the standing field is
        // hit for 40, fall 70; a block stops it because bdefend is 0). F3's one caveat, a field that
        // expires before the walk arrives, is settled by `fieldAliveAt`: the field is a logged object
        // every tick it stands, and its frame chain plus hit_a 3 give its life, so a pair is kept only
        // when the walk arrives while the field is still up.
        const wall = fieldWalls[0];
        const walk = walkInProof(a.me, t0, wall, profile.name);
        // The field must sit strictly between us and John on the walk's own axis, or the walk would
        // step past John without ever reaching it.
        const betweenUs = (a.me.x - wall.x) * (t0.x - wall.x) < 0;
        const laneCross = betweenUs && Math.abs(wall.gap ?? 99) < t0.gap && Math.abs((wall.dz ?? 0) - t0.dz) <= 16;
        // The field's own lifetime, from the log: it must still stand on the tick the walk arrives.
        const arrive = tick + (walk?.ticks ?? 0);
        const life = walk ? fieldAliveAt(info.run, wall.slot, tick, arrive) : null;
        if (walk && betweenUs && life && life.alive) {
          const check = auditPair('field_punishes_walk_in', A, B, ruledOut, profile, names);
          if (check.ok) {
            recordCollected(split, 'field_punishes_walk_in', info.run, tick, {
              family: 'field_punishes_walk_in', id, run: info.run, names,
              ruled_out: ruledOut, bad_side: 'B',
              verification: 'frame_simulator F3 + logged field lifetime',
              // Name the proof by what it proves: the field's logged frame gave its exact box and its
              // logged first tick gave its age (live), or the box was a union and the age still proved
              // the field alive at arrival.
              walk_in_proof: walk.tier === 'swept_frame' ? 'swept_frame_live' : 'swept_union_live',
              evidence: { field_tier: walk.tier, field_frame: walk.frame ?? null, field_first_tick: life.first,
                field_last_tick: life.last, field_lifespan_logged: life.lifespan,
                field_model_life_ticks: life.model_life, field_frame_at_tick: life.frameAtTick,
                field_frame_at_arrival: life.frameAtArrival,
                field_left_at_tick: life.leftAtTick, field_left_at_arrival: life.leftAtArrival,
                walk_ticks: walk.ticks, arrive_tick: arrive,
                field_slot: wall.slot ?? null,
                field_gap: Math.round(Math.abs(wall.x - a.me.x)), foe_gap: Math.round(t0.gap),
                dz_field_me: Math.round(wall.z - a.me.z), dz_field_foe: Math.round(wall.z - t0.z) },
              why: `John's standing field at ${Math.round(Math.abs(wall.x - a.me.x))} sits between us and John (${Math.round(t0.gap)}). Walking or running in [${ruledOut.join(', ')}] is fine with no field (A) but the field hits for 40 and knocks down (F3) in B. ${walk.why} The log shows the field standing from tick ${life.first} to ${life.last} (${life.lifespan} ticks; its frame chain plus hit_a 3 allow up to ${life.model_life}), so it is still there when the walk reaches it on tick ${arrive} (${life.leftAtArrival} ticks of log left).`,
              A, B, diff: check.diff,
            }, 0, {});
          }
        } else if (walk && betweenUs) {
          // Nothing disappears silently (rule 8): name why the walk-in pair was dropped.
          recordDrop('field_punishes_walk_in',
            life === undefined ? 'no_ticks_log_for_run'
              : life?.unprovable ?? 'field_expires_before_the_walk_arrives');
        } else {
          recordDrop('field_punishes_walk_in',
            laneCross ? 'field_box_not_logged_and_not_crossed_by_a_walk' : 'walk_in_lane_not_crossing');
        }
      }
    }

    // 8. block_from_behind: blocking, threat front (A) vs behind (B). The
    // block stops it in front and never behind (G1).
    if ((myDoing === 'blocking') && !a.held && t0.onScreen !== false && t0.aligned && t0.infront
        && t0.gap <= 140
        && canCollect(split, 'block_from_behind', info.run, tick, 25)) {
      const facingThreat = t0.dx >= 0 ? 'right' : 'left';
      const facingAway = t0.dx >= 0 ? 'left' : 'right';
      const baseMe = { ...a.me, frame: 110, waiting: 0, guard: 0 };
      const mkT = (infront) => syncThreat({
        ...t0, x: a.me.x + sign * t0.gap, dx: sign * t0.gap, gap: t0.gap,
        range: Math.hypot(t0.gap, t0.dz), infront, facing: facingAway,
      });
      const A = buildStudentAsk({ ...a, me: { ...baseMe, facing: facingThreat }, threats: [mkT(true)] }, a.me.name);
      const B = buildStudentAsk({ ...a, me: { ...baseMe, facing: facingAway }, threats: [mkT(false)] }, a.me.name);
      if (A.state.me.guard_state === 'blocking' && A.state.threats[0]?.side === 'front' && B.state.threats[0]?.side === 'behind') {
        const ruledOut = ['defend'].filter((k) => k in A.options && k in B.options);
        const check = auditPair('block_from_behind', A, B, ruledOut, profile, names);
        if (check.ok) {
          recordCollected(split, 'block_from_behind', info.run, tick, {
            family: 'block_from_behind', id, run: info.run, names,
            ruled_out: ruledOut, bad_side: 'B',
            verification: 'engine-proofs G1 (7!=T.state||60<d.Uo||t.Je[s].As==t.Je[i].As&&0<=d.To)',
            why: `Blocking frame 110 (state 7) at gap ${Math.round(t0.gap)}. In A the threat is in front and defend stops it; in B it is behind (same facing as us) and the block does not stop it (G1).`,
            A, B, diff: check.diff,
          }, 0, {});
        }
      }
    }

    // 9. chaser_vs_melee: inbound normal ball (A) vs inbound chaser (B), punch
    // on the menu. The punch sends a normal ball back (threat ends) but a
    // chaser comes back and steers again (B5: frame 30 back to flying).
    if (myStand && !a.held && t0.onScreen !== false && t0.name === 'Dennis'
        && canCollect(split, 'chaser_vs_melee', info.run, tick, 20)) {
      const live = [...(a.energy ?? []), ...(a.flying ?? [])];
      const baseBall = live.find((o) => o.id !== 215 && ballClsOf(o) === 'normal'
        && (o.closing || o.inFlight) && !o.passed && o.group === t0.team && o.gap >= 40 && o.gap <= 220 && (o.zGap ?? 99) <= 20);
      if (baseBall && 'punch' in buildStudentAsk({ ...a }, a.me.name).options) {
        const donor = takeChaser(info.run);
        if (donor) {
          const bB = { ...baseBall, id: 215, name: 'dennis_chase', frame: donor.ball.frame, speed: donor.ball.speed, pace: donor.ball.speed };
          const swap = (list) => (list ?? []).map((o) => (o === baseBall ? bB : o));
          const arenaA = { ...a };
          const arenaB = { ...a, energy: swap(a.energy), flying: swap(a.flying) };
          const A = buildStudentAsk(arenaA, a.me.name);
          const B = buildStudentAsk(arenaB, a.me.name);
          if ('punch' in A.options && 'punch' in B.options) {
            // Engine rule via meet(): a fist sends a normal ball back (B3),
            // but a chaser (id 215) comes back and steers again (B5).
            // Geometry: punch must be able to meet the ball — require the
            // ball close and on our line, and a real punch plan from here.
            const punchMove = (profile.moves ?? []).find((m) => label(m) === 'punch' && m.kind === 'melee');
            const reach = punchMove ? contactReach(punchMove) : 70;
            const near = (baseBall.gap ?? 999) <= Math.max(90, reach + 20) && (baseBall.zGap ?? 99) <= 16 && baseBall.infront !== false;
            const fist = { kind: 'strike', effect: 0 };
            const resA = meet(fist, { kind: 'ball', cls: 'normal', id: baseBall.id });
            const resB = meet(fist, { kind: 'ball', cls: 'normal', id: 215 });
            const okA = resA.theirs === 'sent_back' && resA.rules.includes('B3');
            const okB = resB.theirs === 'sent_back_homes' && resB.rules.includes('B5');
            const planOk = (combatMove('punch', arenaA, profile) ?? []).length > 0;
            if (!near) recordDrop('chaser_vs_melee', 'ball_out_of_punch_reach');
            else if (!okA) recordDrop('chaser_vs_melee', 'normal_meet_not_confirmed');
            else if (!okB) recordDrop('chaser_vs_melee', 'chaser_meet_not_confirmed');
            else if (!planOk) recordDrop('chaser_vs_melee', 'punch_plan_missing');
            else {
              const check = auditPair('chaser_vs_melee', A, B, ['punch'], profile, names);
              if (check.ok) {
                recordCollected(split, 'chaser_vs_melee', info.run, tick, {
                  family: 'chaser_vs_melee', id, run: info.run, names,
                  ruled_out: ['punch'], bad_side: 'B',
                  verification: 'frame_simulator B5',
                  evidence: { donor_run: donor.run, donor_tick: donor.tick, gap: Math.round(baseBall.gap ?? 0) },
                  why: `Inbound normal ball (A, real ${baseBall.name ?? baseBall.id} at ${Math.round(baseBall.gap ?? 0)}) vs inbound chaser (B, same-split Dennis donor ${donor.run}/${donor.tick}). Punch sends the normal ball back (threat ends) but the chaser returns and steers again (B5 sent_back_homes, threat remains), so punching fails in B.`,
                  A, B, diff: check.diff,
                }, 0, {});
              }
            }
          }
        }
      }
    }
    // 9b. Reverse direction: a real inbound chaser (B) with the ball swapped
    // to a same-split real Dennis normal ball (A). Same proof, opposite
    // donor direction; seeds splits where normal-first moments are rare.
    if (myStand && !a.held && t0.onScreen !== false && t0.name === 'Dennis'
        && canCollect(split, 'chaser_vs_melee', info.run, tick, 20)) {
      const live = [...(a.energy ?? []), ...(a.flying ?? [])];
      const chaserBall = live.find((o) => o.id === 215 && ballClsOf(o) === 'normal'
        && (o.closing || o.inFlight) && !o.passed && o.group === t0.team && o.gap >= 40 && o.gap <= 220 && (o.zGap ?? 99) <= 20);
      if (chaserBall && 'punch' in buildStudentAsk({ ...a }, a.me.name).options) {
        const donor = takeDennisNormal(info.run);
        if (donor) {
          const bA = { ...chaserBall, id: donor.ball.id, name: 'dennis_ball', frame: donor.ball.frame, speed: donor.ball.speed, pace: donor.ball.speed };
          const swap = (list) => (list ?? []).map((o) => (o === chaserBall ? bA : o));
          const arenaA = { ...a, energy: swap(a.energy), flying: swap(a.flying) };
          const arenaB = { ...a };
          const A = buildStudentAsk(arenaA, a.me.name);
          const B = buildStudentAsk(arenaB, a.me.name);
          if ('punch' in A.options && 'punch' in B.options) {
            const punchMove = (profile.moves ?? []).find((m) => label(m) === 'punch' && m.kind === 'melee');
            const reach = punchMove ? contactReach(punchMove) : 70;
            const near = (chaserBall.gap ?? 999) <= Math.max(90, reach + 20) && (chaserBall.zGap ?? 99) <= 16 && chaserBall.infront !== false;
            const fist = { kind: 'strike', effect: 0 };
            const resA = meet(fist, { kind: 'ball', cls: 'normal', id: bA.id });
            const resB = meet(fist, { kind: 'ball', cls: 'normal', id: 215 });
            const okA = resA.theirs === 'sent_back' && resA.rules.includes('B3');
            const okB = resB.theirs === 'sent_back_homes' && resB.rules.includes('B5');
            const planOk = (combatMove('punch', arenaA, profile) ?? []).length > 0;
            if (!near) recordDrop('chaser_vs_melee', 'ball_out_of_punch_reach');
            else if (!okA) recordDrop('chaser_vs_melee', 'normal_meet_not_confirmed');
            else if (!okB) recordDrop('chaser_vs_melee', 'chaser_meet_not_confirmed');
            else if (!planOk) recordDrop('chaser_vs_melee', 'punch_plan_missing');
            else {
              const check = auditPair('chaser_vs_melee', A, B, ['punch'], profile, names);
              if (check.ok) {
                recordCollected(split, 'chaser_vs_melee', info.run, tick, {
                  family: 'chaser_vs_melee', id, run: info.run, names,
                  ruled_out: ['punch'], bad_side: 'B',
                  verification: 'frame_simulator B5',
                  evidence: { donor_run: donor.run, donor_tick: donor.tick, gap: Math.round(chaserBall.gap ?? 0) },
                  why: `Inbound normal ball (A, same-split Dennis donor ${donor.run}/${donor.tick}) vs inbound chaser (B, real at ${Math.round(chaserBall.gap ?? 0)}). Punch sends the normal ball back (threat ends) but the chaser returns and steers again (B5 sent_back_homes, threat remains), so punching fails in B.`,
                  A, B, diff: check.diff,
                }, 1, {});
              }
            }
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
  const picked = [], usedIds = new Set(), perRun = new Map(), perMatchup = new Map(), ticksByRun = new Map();
  const passes = [[1, 40, 6], [1, 15, limit], [2, 35, 12], [2, 15, limit], [3, 25, limit], [4, 20, limit], [MAX_PER_RUN, 10, limit], [MAX_PER_RUN, 1, limit]];
  for (const [maxRun, minTickGap, maxMatchup] of passes) {
    for (const c of ordered) {
      if (picked.length >= limit) break;
      if (usedIds.has(c.id)) continue;
      if ((perRun.get(c.run) ?? 0) >= maxRun) continue;
      const mu = `${c.names.me}_vs_${c.names.threats[0]}`;
      if ((perMatchup.get(mu) ?? 0) >= maxMatchup) continue;
      const ts = ticksByRun.get(c.run) ?? [];
      if (ts.some((t) => Math.abs(t - c._tick) < minTickGap)) continue;
      usedIds.add(c.id); picked.push(c);
      perRun.set(c.run, (perRun.get(c.run) ?? 0) + 1);
      perMatchup.set(mu, (perMatchup.get(mu) ?? 0) + 1);
      ts.push(c._tick); ticksByRun.set(c.run, ts);
    }
  }
  return picked;
}

const selected = { train: {}, dev: {} };
for (const split of ['train', 'dev']) for (const fam of FAMILIES) selected[split][fam] = selectDiverse(pools[split][fam], TARGETS[fam][split]);
const stripMeta = ({ _tick, _priority, _meta, ...row }) => row;
const trainOutRows = FAMILIES.flatMap((f) => selected.train[f]).map(stripMeta);
const devOutRows = FAMILIES.flatMap((f) => selected.dev[f]).map(stripMeta);
const usedTrainRuns = new Set(trainOutRows.map((r) => r.run));
const usedDevRuns = new Set(devOutRows.map((r) => r.run));
const overlapTrainDev = [...usedTrainRuns].filter((r) => usedDevRuns.has(r));
const perRunCapViolations = [];
for (const [splitName, byFam] of [['train', selected.train], ['dev', selected.dev]]) {
  for (const [fam, list] of Object.entries(byFam)) {
    const counts = new Map();
    for (const r of list) counts.set(r.run, (counts.get(r.run) ?? 0) + 1);
    for (const [run, n] of counts) if (n > MAX_PER_RUN) perRunCapViolations.push({ split: splitName, fam, run, n });
  }
}
const nonTaughtViolations = [...trainOutRows, ...devOutRows].filter((r) => !TAUGHT.has(r.names.me) || !r.names.threats.every((n) => TAUGHT.has(n))).length;
const mirrorViolations = [...trainOutRows, ...devOutRows].filter((r) => r.names.me.toLowerCase() === r.names.threats[0].toLowerCase()).length;
if (overlapTrainDev.length || perRunCapViolations.length || nonTaughtViolations || mirrorViolations) {
  console.error('INTEGRITY CHECK FAILED:', JSON.stringify({ overlapTrainDev, perRunCapViolations, nonTaughtViolations, mirrorViolations }, null, 2));
  process.exit(1);
}
mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(TRAIN_OUT, trainOutRows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
writeFileSync(DEV_OUT, devOutRows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

const summarizeSplit = (list) => {
  const diffCounts = {}, runs = new Set(), matchups = new Set(), perRun = new Map();
  for (const r of list) {
    runs.add(r.run); matchups.add(`${r.names.me}_vs_${r.names.threats[0]}`);
    perRun.set(r.run, (perRun.get(r.run) ?? 0) + 1);
    for (const p of r.diff) diffCounts[p] = (diffCounts[p] ?? 0) + 1;
  }
  return { pairs: list.length, distinctRuns: runs.size, distinctMatchups: matchups.size, maxPerRun: perRun.size ? Math.max(...perRun.values()) : 0, diffPathCounts: Object.fromEntries(Object.entries(diffCounts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) };
};
const familyReport = {};
for (const fam of FAMILIES) {
  familyReport[fam] = {
    target: TARGETS[fam],
    train: summarizeSplit(selected.train[fam]),
    dev: summarizeSplit(selected.dev[fam]),
    poolSizes: { train: pools.train[fam].length, dev: pools.dev[fam].length },
    allowedDiffRationale: AUDIT_SPEC[fam].rationale,
    droppedByAudit: auditDrops[fam],
    funnel: {
      train: { ...{ entered: 0, considered: 0, pooled: 0, drops: {} }, ...(funnels.train[fam] ?? {}), kept: selected.train[fam].length },
      dev: { ...{ entered: 0, considered: 0, pooled: 0, drops: {} }, ...(funnels.dev[fam] ?? {}), kept: selected.dev[fam].length },
    },
  };
}
const report = { outputs: { train: TRAIN_OUT, dev: DEV_OUT }, totals: { trainPairs: trainOutRows.length, devPairs: devOutRows.length, trainDistinctRuns: usedTrainRuns.size, devDistinctRuns: usedDevRuns.size, scannedRuns, scannedTicks, totalDroppedByAudit: Object.values(auditDrops).reduce((s, x) => s + x.dropped, 0) }, overlapChecks: { train_x_dev: overlapTrainDev.length, per_run_cap_violations: perRunCapViolations.length, non_base_fighter_rows: nonTaughtViolations, mirror_rows: mirrorViolations }, families: familyReport };
writeFileSync(`${OUT_DIR}/report-flips-knowledge.json`, JSON.stringify(report, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(report, null, 2));
