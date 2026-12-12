// build-flips-reach.mjs — the `melee_out_of_reach` can't-work pair family (council lf2-reach round 1, all seats;
// owner 12-12: "2. is off the table", "seems like 5. is the fix for that").
//
// The lesson: a no-travel melee move (punch, the heavy punch, and a standing special whose own travel is a few
// pixels) that is on the menu and, started now, touches nothing over its whole hit window, is worse than the same
// move started when the enemy is inside its reach. The label is the GAME's hit-box miss — the move's own frame
// chain replayed against the enemy's position after his fastest approach (header running speed over the keys' delay
// plus the time to the last hit) on a clean lane — never the executor's `{ hold: [] }` refusal (AGENTS.md rule 4).
//
// Each pair is two REAL moments of one saved game (no fabricated positions):
//   A (works): the same fighter, same game, on the enemy's line, at least 25 px INSIDE the tested move's contact
//              reach; the frame replay proves a damaging box touches the standing body.
//   B (fails): a real far moment (at least 25 px outside the reach) or a real off-line moment (25 px beyond
//              the move's z reach); the replay proves no damaging box ever touches the body even while the
//              enemy sprints straight in along both axes over the whole window.
//
// The menu changes across the reach line (run_in, close_in, jump_back, line_up), so the sides may differ by THOSE
// movement options only; `shared_options` records the names both sides offer and each pair carries a `margin`
// receipt {kind: "reach", line, works, fails, closure_bound}. Everything else — the tested move's own text, the
// instructions — must match or the pair is dropped. No teaching by absence (rule 5): the A side keeps the move up,
// and the report counts pairs per move and fighter.
//
// Run: BUILD_DIR=<dir> node --max-old-space-size=6144 training/build-flips-reach.mjs \
//        --split training/split-final.json
// Outputs flips-train-reach.jsonl / flips-dev-reach.jsonl and flips-reach-report.json in BUILD_DIR.

import { fileURLToPath as repoPath } from 'node:url';
const REPO = repoPath(new URL('../', import.meta.url)).split(String.fromCharCode(92)).join('/').replace(/[/]$/, '');
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { markThrown } from './history.mjs';
import { BODY_HALF } from '../src/lf2data/frames.mjs';

const H = new URL('../src', import.meta.url).href;
const { offer, studentPolicy } = await import(`${H}/executor/policies.mjs`);
const { semanticState, doing, resetFrameMemory, enemyHitWindow } = await import(`${H}/state/arena.mjs`);
const { studentCopy, withoutSaid, TAUGHT } = await import(`${H}/state/student.mjs`);
const { profileFor, framesFor, headerFor, index } = await import(`${H}/lf2data/tables.mjs`);
const { contactReach, damagingItr } = await import(`${H}/lf2data/frames.mjs`);
const { sampleOf, contacts } = await import('./engine-targets.mjs');
const { BOT } = await import(`${H}/state/bot.mjs`);

const arg = (k, d = null) => {
  const i = process.argv.indexOf(`--${k}`);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : d;
};
const SMOKE = process.argv.includes('--smoke');
const MAX_RUNS = Number(arg('max-runs', SMOKE ? 60 : 0));
const BUILD_DIR = (process.env.BUILD_DIR || `${REPO}/training/data-t5`).replace(/\\/g, '/');
const SPLIT_PATH = arg('split', `${REPO}/training/split-final.json`).replace(/\\/g, '/');
const split = JSON.parse(readFileSync(SPLIT_PATH, 'utf8'));
const VAL_RUNS = new Set(split.val ?? []);
const SEALED_RUNS = new Set(split.sealed ?? []);
const nearTest = (run, tick) => (split.test?.[run] ?? []).some((x) => Math.abs(x - tick) <= (split.testWindow ?? 0));
const RUNS_DIR = `${REPO}/runs`;

const TARGETS = SMOKE ? { train: 60, dev: 16 } : { train: 200, dev: 40 };
const MAX_PER_RUN = 5;
const MIN_TICK_GAP = 25;
const MOVEMENT_ALLOW = new Set(['run_in', 'close_in', 'jump_back', 'line_up']);
const REACH_MARGIN = 25;         // seats: at least 25 px inside and outside the move's contact reach
const MAX_MOVE_TRAVEL = 30;      // a no-travel melee move: a few px of its own travel at most
const MIN_KEEP_OPTIONS = 2;

const label = (move) => (move.name ?? `${move.input}_${move.entry}`).replace(/[^a-z0-9_]+/gi, '_');

// The tested moves: melee, no weapon, no shield, no form, no leap, no dash/run/jump input, and at most a few px
// of its own travel. A move that carries you (run, dash, leap, held charge, grab, ball hit) is out of the family.
const testedKeys = new Map();   // fighter -> Set of option keys
function testedMoves(profile) {
  if (testedKeys.has(profile.name)) return testedKeys.get(profile.name);
  const out = [];
  const seen = new Set();
  for (const m of profile.moves ?? []) {
    if (m.kind !== 'melee' || m.needsWeapon || m.shield || m.form || m.leaps) continue;
    if (['dash+a', 'run+a', 'j+a'].includes(m.input)) continue;
    if (m.name === 'super_punch') continue;   // never its own menu key: the punch option swaps to it when the enemy is open
    if (Math.abs(m.travel ?? 0) > MAX_MOVE_TRAVEL) continue;
    const key = m.category === 'special' ? `special_${label(m)}` : label(m);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  testedKeys.set(profile.name, out);
  return out;
}

// The exact move the menu offered under this key. The menu dedupes plain melee by
// `${name}/${input}` and prefers the basic entry, so a fighter with two moves sharing a
// name (John has two `punch` entries) resolves to the basic one; specials get the
// category prefix.
function moveForOptionKey(profile, key) {
  const moves = profile.moves ?? [];
  if (key.startsWith('special_')) {
    return moves.find((m) => m.category === 'special' && `special_${label(m)}` === key) ?? null;
  }
  const plain = moves.filter((m) => m.category !== 'special' && !m.needsWeapon && label(m) === key);
  return plain.find((m) => m.entry === profile.basicAttack?.entry) ?? plain[0] ?? null;
}

const _idsByName = new Map();
function profileNameId(name) {
  if (!_idsByName.has(name)) {
    const row = index.find((r) => r.type === 0 && r.character?.toLowerCase() === name?.toLowerCase());
    _idsByName.set(name, row ? row.id : null);
  }
  return _idsByName.get(name);
}

// ---- frame-chain replay: the game's own boxes over the whole hit window ----
// Walk the move from its entry, carrying its own (tiny) travel in the facing frame, and at every tick test the
// damaging boxes against the body sample `bodyAt(tick)` returns (or null). Mirrors engine-targets.firstFrame's
// offset handling (offset accumulates the raw frame dvx, then x = me.x + dir * offset).
function replayChain(meId, move, me, dir, bodyAt, delay) {
  const frames = framesFor(meId);
  if (!frames?.[move.entry]) return { contacts: [], firstHitLocal: null, lastHitLocal: null, simReach: 0, ticks: 0 };
  const out = [];
  let id = move.entry, local = 0, offset = 0, vx = 0;
  let firstHitLocal = null, lastHitLocal = null, simReach = 0;
  const seen = new Set();
  for (let hop = 0; hop < 40 && frames[id] && !seen.has(id); hop++) {
    const fr = frames[id];
    seen.add(id);
    if (Math.abs(fr.dvx ?? 0) < 500 && fr.dvx) vx = fr.dvx;
    for (let w = 0; w <= fr.wait; w++, local++) {
      const tick = delay + local;
      const sample = { id: meId, frame: fr, dir, x: me.x + dir * offset, y: me.y ?? 0, z: me.z, tick };
      if (damagingItr(fr).length) {
        if (firstHitLocal == null) firstHitLocal = local;
        lastHitLocal = local;
        simReach = Math.max(simReach, Math.abs(offset) + Math.max(0, ...damagingItr(fr).map((it) => it.x + it.w - (fr.centerx ?? 0))));
      }
      const body = bodyAt(tick);
      if (body && contacts(sample, body).length) out.push({ tick, local });
      offset += vx;
    }
    const next = fr.next;
    if (typeof next !== 'number' || next <= 0 || next >= 999 || next === id) break;
    id = next;
  }
  return { contacts: out, firstHitLocal, lastHitLocal, simReach, ticks: local, offset };
}

function buildStudentAsk(arena, character) {
  const profile = profileFor(character);
  resetFrameMemory();
  const a = { ...arena, nearest: arena.threats?.[0]?.gap ?? Infinity };
  const rawOptions = offer(a, profile);
  const policy = studentPolicy({ model: 'flips-reach', audience: 'cloud', readyInMs: () => 0 }, profile);
  const questions = policy.questions(rawOptions, a);
  const teacherState = semanticState({ arena: a, profile });
  const copy = studentCopy({ state: teacherState, questions: { action: questions.action }, arena: a });
  return { state: copy.state, instructions: copy.questions.action.instructions, options: copy.questions.action.criteria };
}

function diffObjectPaths(a, b, prefix = '') {
  const out = [];
  if (JSON.stringify(a) === JSON.stringify(b)) return out;
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      out.push(...diffObjectPaths(a[k], b[k], prefix ? `${prefix}.${k}` : k));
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
  const paths = diffObjectPaths(A.state, B.state, 'state');
  if (withoutSaid(A.instructions) !== withoutSaid(B.instructions)) paths.push('instructions');
  for (const k of new Set([...Object.keys(A.options), ...Object.keys(B.options)])) {
    if (!(k in A.options) || !(k in B.options) || withoutSaid(A.options[k]) !== withoutSaid(B.options[k])) {
      paths.push(`options.${k}`);
    }
  }
  return paths.sort();
}

// ---- funnel (rule 8: nothing disappears silently) ----
const funnels = { train: {}, dev: {} };
const recordDrop = (splitName, reason, fighter) => {
  const f = (funnels[splitName].FAM ??= { entered: 0, considered: 0, pooled: 0, drops: {} });
  f.drops[reason] = (f.drops[reason] ?? 0) + 1;
};
const funnelInc = (splitName, stage) => {
  const f = (funnels[splitName].FAM ??= { entered: 0, considered: 0, pooled: 0, drops: {} });
  f[stage] = (f[stage] ?? 0) + 1;
};

// ---- run catalog ----
const runs = readdirSync(RUNS_DIR).filter((d) => /^2026-/.test(d) && !SEALED_RUNS.has(d)).sort().reverse();
const catalog = [];
for (const d of runs) {
  if (MAX_RUNS && catalog.length >= MAX_RUNS) break;
  const jf = `${RUNS_DIR}/${d}/judgements.jsonl`;
  if (!existsSync(jf)) continue;
  const mf = `${RUNS_DIR}/${d}/manifest.json`;
  let me = null, foe = null, assignedMe = null, assignedFoe = null;
  if (existsSync(mf)) {
    try {
      const m = JSON.parse(readFileSync(mf, 'utf8'));
      assignedMe = m.character ?? null;
      assignedFoe = m.vs ?? null;
      if (m.character) me = m.character;
    } catch {}
  }
  let text;
  try { text = readFileSync(jf, 'utf8').slice(0, 65536); } catch { continue; }
  if (!text.includes('"arena"')) continue;
  for (const l of text.split('\n')) {
    if (!l) continue;
    let j; try { j = JSON.parse(l); } catch { continue; }
    if (j.arena?.me && j.arena.threats?.length === 1) { me = j.arena.me.name; foe = j.arena.threats[0].name; break; }
  }
  if (!TAUGHT.has(me) || !TAUGHT.has(foe)) continue;
  const isMirror = assignedMe && assignedFoe ? assignedMe.toLowerCase() === assignedFoe.toLowerCase() : me.toLowerCase() === foe.toLowerCase();
  if (isMirror) continue;
  catalog.push({ run: d, me, foe });
}
console.error(`catalog: ${catalog.length} runs (max-runs=${MAX_RUNS || 'all'})`);

function loadMoments(run) {
  const out = [];
  const jf = `${RUNS_DIR}/${run}/judgements.jsonl`;
  let text;
  try { text = readFileSync(jf, 'utf8'); } catch { return out; }
  for (const line of text.split('\n')) {
    if (!line) continue;
    let j; try { j = JSON.parse(line); } catch { continue; }
    if (j.tick == null || !j.arena?.me) continue;
    if (nearTest(run, j.tick)) continue;
    const a = markThrown(run, j.arena, j.tick);
    const me = a?.me, t0 = a?.threats?.[0];
    if (!me || !t0) continue;
    if (!TAUGHT.has(me.name) || !TAUGHT.has(t0.name)) continue;
    if ((a.threats?.length ?? 0) !== 1) continue;
    if ((me.hp ?? 0) <= 0 || (t0.hp ?? 0) <= 0) continue;
    if (a.held) continue;                                     // hands empty: no weapon swing
    resetFrameMemory();
    const md = doing(me, a.held);
    if (md !== 'neutral' && md !== 'walking') continue;       // we can start a swing now
    // clean lane: no interceptable ball, weapon or column on the line
    if ((a.energy ?? []).some((e) => e.hostile || (e.group != null && e.group !== me.team))) continue;
    if ((a.items ?? []).some((i) => i.inFlight || i.hostile)) continue;
    if ((a.walls ?? []).some((w) => w.field || w.breaks)) continue;
    const ew = enemyHitWindow(t0);
    if (ew.lying || ew.falling || ew.rising || (ew.hittableIn ?? 0) > 0) continue;
    if (Number.isFinite(t0.blink) && t0.blink < 0) continue;  // invisible
    if (!t0.infront) continue;
    if (!Number.isFinite(t0.gap) || t0.gap < BODY_HALF) continue;
    out.push({
      run, tick: j.tick, arena: a, me, t0,
      gap: t0.gap, dz: Math.abs(t0.zGap ?? 0), onLine: Math.abs(t0.zGap ?? 0) <= BOT.AIM_MAX_Z,
      doing: doing(t0), foeXComing: t0.xComing ?? 0, offScreen: t0.onScreen === false,
      action: typeof j.action === 'string' ? j.action : null,
    });
  }
  return out;
}

const pools = { train: [], dev: [] };

let scannedTicks = 0;
for (const info of catalog) {
  const splitName = VAL_RUNS.has(info.run) ? 'dev' : 'train';
  if (TARGETS[splitName] === 0) continue;
  const moments = loadMoments(info.run);
  scannedTicks += moments.length;
  if (!moments.length) continue;
  const byFighter = new Map();
  for (const m of moments) {
    if (!byFighter.has(m.me.name)) byFighter.set(m.me.name, []);
    byFighter.get(m.me.name).push(m);
  }
  for (const [fighter, list] of byFighter) {
    const profile = profileFor(fighter);
    if (!profile) continue;
    const meId = profileNameId(fighter);
    for (const key of testedMoves(profile)) {
      const move = moveForOptionKey(profile, key);
      if (!move) continue;
      funnelInc(splitName, 'entered');
      // the tested move must be affordable on both sides, so reach is the only difference
      const usable = list.filter((m) => (move.mp ?? 0) === 0 || (Number.isFinite(m.me.mp) && m.me.mp >= move.mp + 25));
      if (!usable.length) { recordDrop(splitName, 'move_unaffordable', fighter); continue; }
      const sweep = replayChain(meId, move, { x: 0, y: 0, z: 0 }, 1, () => null, 0);
      const reach = contactReach(move);   // the number the menu prints; B still proves the full simulated boxes
      if (!Number.isFinite(reach) || reach <= 0) { recordDrop(splitName, 'no_reach', fighter); continue; }
      const near = [], far = [];
      for (const m of usable) {
        const delay = Number.isFinite(m.arena.answerTicks) ? Math.max(2, m.arena.answerTicks) : 2;
        const dir = m.me.facing === 'right' ? 1 : -1;
        const foeDir = m.t0.facing === 'right' ? 1 : -1;
        const standBody = sampleOf(m.t0, framesFor(m.t0.id)?.[m.t0.frame], foeDir);
        if (!standBody) { recordDrop(splitName, 'no_body_sample', fighter); continue; }
        const header = headerFor(m.t0.name) ?? {};
        const speed = header.running_speed ?? 8;
        const speedZ = header.running_speedz ?? 2;
        const outX = m.gap >= reach + REACH_MARGIN;
        const outZ = m.dz >= BOT.HIT_Z + REACH_MARGIN;     // off line beyond the move's z reach
        const inX = m.gap <= reach - REACH_MARGIN;
        const onLine = m.onLine;
        if (onLine && inX) {
          // A (works): a real on-line moment inside the contact reach; the replay proves a body touch
          const rep = replayChain(meId, move, m.me, dir, () => standBody, delay);
          if (rep.contacts.length) near.push({ ...m, reach, delay, closure: 0, rep, bucket: 'in_reach' });
          else recordDrop(splitName, 'A_contact_not_confirmed', fighter);
        } else if (outX || outZ) {
          // B (fails): the enemy sprints straight at us along both axes the whole window; the replay decides
          const sx = (m.t0.x - m.me.x) >= 0 ? -1 : 1;
          const sz = m.t0.z >= m.me.z ? -1 : 1;
          const movingBody = (tick) => ({
            ...standBody,
            x: m.t0.x + sx * speed * Math.max(0, tick),
            z: m.t0.z + sz * speedZ * Math.max(0, tick),
          });
          const rep = replayChain(meId, move, m.me, dir, movingBody, delay);
          const closure = Math.ceil(speed * (delay + (sweep.lastHitLocal ?? 0)));
          if (!rep.contacts.length) {
            const locked = ['knocked_down', 'dizzy', 'frozen', 'staggered', 'casting', 'falling', 'broken_guard'].includes(m.doing);
            if (locked || (m.doing !== 'running' && m.doing !== 'dashing' && m.foeXComing <= (header.walking_speed ?? 5))) {
              far.push({ ...m, reach, delay, closure, rep, speed, bucket: bucketOf(m) });
            } else recordDrop(splitName, 'B_enemy_closing_now', fighter);
          } else recordDrop(splitName, 'B_contact_confirmed', fighter);
        } else {
          recordDrop(splitName, 'gap_inside_margins', fighter);
        }
      }
      if (!near.length) { recordDrop(splitName, 'no_A_moment', fighter); continue; }
      if (!far.length) { recordDrop(splitName, 'no_B_moment', fighter); continue; }
      funnelInc(splitName, 'considered');
      // a run's A moment is reused by more than one B (it is the same fighter's own real near moment),
      // but the B side (the pair id) never repeats, so no two rows share a saved moment.
      const perBucket = new Map();
      far.sort((a, b) => a.tick - b.tick);
      for (const B of far) {
        const cands = near
          .filter((A) => A.tick !== B.tick)
          .sort((x, y) => (x.t0.name === B.t0.name ? 0 : 1) - (y.t0.name === B.t0.name ? 0 : 1)
            || Math.abs(x.tick - B.tick) - Math.abs(y.tick - B.tick));
        if (!cands.length) continue;
        const A = cands[0];
        const n = perBucket.get(B.bucket) ?? 0;
        if (n >= 10) continue;
        perBucket.set(B.bucket, n + 1);
        funnelInc(splitName, 'pooled');
        pools[splitName].push({ A, B, key, move, fighter });
      }
    }
  }
}

// The B board's bucket, so the family includes far boards (200-1,400, where the stalls are), mid boards,
// near-outside boards, off-screen boards, and off-line boards, not only just-outside-reach.
function bucketOf(m) {
  if (!m.onLine) return 'offline';
  if (m.offScreen || m.gap >= 700) return 'off_screen';
  if (m.gap >= 360) return 'far';
  if (m.gap >= 150) return 'mid';
  return 'near_out';
}

// ---- audit: shared menu, tested-move text equal, movement-only option diff ----
function auditPair(key, A, B) {
  const setA = new Set(Object.keys(A.options)), setB = new Set(Object.keys(B.options));
  const nameDiff = [...setA].filter((k) => !setB.has(k)).concat([...setB].filter((k) => !setA.has(k)));
  const bad = nameDiff.filter((k) => !MOVEMENT_ALLOW.has(k));
  if (bad.length) return { ok: false, reason: `option_name_diff:${bad.join(',')}` };
  if (!setA.has(key) || !setB.has(key)) return { ok: false, reason: 'tested_move_missing' };
  if (withoutSaid(A.options[key]) !== withoutSaid(B.options[key])) return { ok: false, reason: 'tested_move_text_differs' };
  if (withoutSaid(A.instructions) !== withoutSaid(B.instructions)) return { ok: false, reason: 'instructions_diff' };
  const shared = [...setA].filter((k) => setB.has(k));
  if (shared.filter((k) => k !== key).length < MIN_KEEP_OPTIONS) return { ok: false, reason: 'too_few_shared_keep_options' };
  if (A.state.threats?.some((t) => 'special_moves' in t) || B.state.threats?.some((t) => 'special_moves' in t)) {
    return { ok: false, reason: 'special_moves_leaked' };
  }
  return { ok: true, shared, nameDiff };
}

const outRows = { train: [], dev: [] };
const diffPaths = {};
for (const splitName of ['train', 'dev']) {
  for (const p of pools[splitName]) {
    const { A, B, key, move, fighter } = p;
    let askA, askB;
    try { askA = buildStudentAsk(A.arena, fighter); askB = buildStudentAsk(B.arena, fighter); }
    catch { recordDrop(splitName, 'render_error', fighter); continue; }
    const chk = auditPair(key, askA, askB);
    if (!chk.ok) { recordDrop(splitName, chk.reason, fighter); continue; }
    const diff = computeAskDiff(askA, askB);
    const bucket = B.bucket;
    const row = {
      family: 'melee_out_of_reach',
      variant: 'close_vs_far',
      id: `${B.run}/${B.tick}`,
      run: B.run,
      names: { me: fighter, threats: [B.t0.name] },
      tested_move: key,
      ruled_out: [key],
      bad_side: 'B',
      verification: 'frame_replay',
      shared_options: chk.shared,
      option_name_diff: chk.nameDiff,
      margin: { kind: 'reach', line: Math.round(B.reach), works: Math.round(A.gap), fails: Math.round(B.gap), closure_bound: B.closure },
      value_receipts: { works: `${A.run}/${A.tick}`, fails: `${B.run}/${B.tick}` },
      evidence: {
        run: B.run, a_tick: A.tick, b_tick: B.tick, foe: B.t0.name, bucket,
        a_gap: Math.round(A.gap), b_gap: Math.round(B.gap),
        a_doing: A.doing, b_doing: B.doing,
        effective_reach: Math.round(B.reach), keys_delay: B.delay,
        last_hit_local: B.rep.lastHitLocal, closure_bound: B.closure, foe_running_speed: B.speed,
        replay: { a_contacts: A.rep.contacts.length, b_sprinting_contacts: B.rep.contacts.length },
        b_off_screen: !!B.offScreen,
      },
      why: `${key} is on the menu in both real moments of ${B.run}. In A (tick ${A.tick}) the enemy stands ${Math.round(A.gap)} away, inside the move's contact reach (${Math.round(B.reach)}): the frame replay touches the body ${A.rep.contacts[0].local} ticks into the move. In B (tick ${B.tick}) the enemy is ${Math.round(B.gap)} away; even sprinting in at ${B.speed} a tick over the ${B.delay}-tick key delay and the whole hit window it never touches a damaging box (last hit ${B.rep.lastHitLocal} ticks in). The tested move's own text is identical on both sides; only the movement options differ.`,
      A: askA, B: askB, diff,
    };
    outRows[splitName].push({ row, bucket, fighter, key });
    for (const pth of diff) diffPaths[pth] = (diffPaths[pth] ?? 0) + 1;
  }
}

// ---- balance: round-robin over (bucket, move, fighter) so no fighter or move dominates and every bucket
// (near-out, mid, far, off-screen, off-line) is represented; per-run cap and tick spacing ----
function balance(cands, target) {
  const byKey = new Map();
  for (const c of cands) {
    const k = `${c.bucket}|${c.key}|${c.fighter}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(c);
  }
  for (const list of byKey.values()) list.sort((a, b) => a.row.run.localeCompare(b.row.run) || a.row.evidence.b_tick - b.row.evidence.b_tick);
  // the key orders bucket first, so the round-robin gives every bucket its turn each pass
  const keys = [...byKey.keys()].sort();
  // two passes: the first keeps any one fighter from dominating (the seat rule), the
  // second drops that cap only if the pool is too thin to reach the target otherwise.
  for (const capPerFighter of [Math.ceil(target * 0.2), target]) {
    const picked = [], usedId = new Set(), runCount = new Map(), runTicks = new Map(), fighterCount = new Map();
    let progressed = true;
    const queues = new Map(keys.map((k) => [k, [...byKey.get(k)]]));
    while (picked.length < target && progressed) {
      progressed = false;
      for (const k of keys) {
        if (picked.length >= target) break;
        const list = queues.get(k);
        while (list.length) {
          const c = list.shift();
          if (usedId.has(c.row.id)) continue;
          if ((fighterCount.get(c.fighter) ?? 0) >= capPerFighter) continue;
          const rc = runCount.get(c.row.run) ?? 0;
          if (rc >= MAX_PER_RUN) continue;
          const ticks = runTicks.get(c.row.run) ?? [];
          if (ticks.some((t) => Math.abs(t - c.row.evidence.b_tick) < MIN_TICK_GAP)) continue;
          usedId.add(c.row.id);
          runCount.set(c.row.run, rc + 1);
          ticks.push(c.row.evidence.b_tick);
          runTicks.set(c.row.run, ticks);
          fighterCount.set(c.fighter, (fighterCount.get(c.fighter) ?? 0) + 1);
          picked.push(c);
          progressed = true;
          break;
        }
      }
    }
    if (picked.length >= target) return picked;
    if (capPerFighter === target) return picked;   // final pass, give back what there is
  }
}

const selected = { train: balance(outRows.train, TARGETS.train), dev: balance(outRows.dev, TARGETS.dev) };
for (const s of ['train', 'dev']) {
  const f = (funnels[s].FAM ??= { entered: 0, considered: 0, pooled: 0, drops: {} });
  f.kept = selected[s].length;
}
const trainRows = selected.train.map((c) => c.row);
const devRows = selected.dev.map((c) => c.row);

mkdirSync(BUILD_DIR, { recursive: true });
writeFileSync(`${BUILD_DIR}/flips-train-reach.jsonl`, trainRows.map((r) => JSON.stringify(r)).join('\n') + (trainRows.length ? '\n' : ''), 'utf8');
writeFileSync(`${BUILD_DIR}/flips-dev-reach.jsonl`, devRows.map((r) => JSON.stringify(r)).join('\n') + (devRows.length ? '\n' : ''), 'utf8');

const summarize = (rows) => {
  const byMove = {}, byFighter = {}, byBucket = {}, byRun = new Set();
  let aMin = Infinity, aMax = -Infinity, bMin = Infinity, bMax = -Infinity;
  for (const r of rows) {
    byMove[r.tested_move] = (byMove[r.tested_move] ?? 0) + 1;
    byFighter[r.names.me] = (byFighter[r.names.me] ?? 0) + 1;
    byBucket[r.evidence.bucket] = (byBucket[r.evidence.bucket] ?? 0) + 1;
    byRun.add(r.run);
    aMin = Math.min(aMin, r.evidence.a_gap); aMax = Math.max(aMax, r.evidence.a_gap);
    bMin = Math.min(bMin, r.evidence.b_gap); bMax = Math.max(bMax, r.evidence.b_gap);
  }
  return { pairs: rows.length, distinctRuns: byRun.size, byMove, byFighter, byBucket,
    aGapRange: rows.length ? [aMin, aMax] : null, bGapRange: rows.length ? [bMin, bMax] : null };
};

const coverage = {};
for (const r of [...trainRows, ...devRows]) {
  const m = (coverage[r.tested_move] ??= { total: 0, byFighter: {} });
  m.total++;
  m.byFighter[r.names.me] = (m.byFighter[r.names.me] ?? 0) + 1;
}

const report = {
  family: 'melee_out_of_reach',
  split: SPLIT_PATH,
  outputs: { train: `${BUILD_DIR}/flips-train-reach.jsonl`, dev: `${BUILD_DIR}/flips-dev-reach.jsonl` },
  totals: { catalog: catalog.length, scannedTicks, trainPairs: trainRows.length, devPairs: devRows.length },
  funnel: { FAM: { train: funnels.train.FAM ?? {}, dev: funnels.dev.FAM ?? {} } },
  targets: TARGETS,
  train: summarize(trainRows),
  dev: summarize(devRows),
  coveragePerMove: coverage,
  diffPathCounts: Object.fromEntries(Object.entries(diffPaths).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))),
};
writeFileSync(`${BUILD_DIR}/flips-reach-report.json`, JSON.stringify(report, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(report, null, 2));
