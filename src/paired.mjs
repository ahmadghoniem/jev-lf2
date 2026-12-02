/**
 * The paired game test's rules, shared by scripts/paired-series.mjs (plays) and scripts/paired-report.mjs (judges), and
 * checked by scripts/check-paired.mjs (housekeeping-1202.md C2; council lf2-s10 Seat C's design, lf2-s11's fixes, and
 * muse's review of 12-02, B5-B13).
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
import { VARIANT, NUMBERS } from './state/student.mjs';

/**
 * What writes every ask: the committed tree of src/ and the build/ tables it reads (git ignores build/), as one
 * sha256; null when src/ has uncommitted changes or git is not there (sol's review, 12-02: the pin left out build/ and
 * the games never said which renderer they used). play.mjs records it in each manifest; a series pins it.
 */
export function rendererPin(root = '.') {
  try {
    const git = (cmd) => execSync(`git ${cmd}`, { encoding: 'utf8', cwd: root }).trim();
    if (git('status --porcelain -- src')) return null;
    const h = createHash('sha256').update(git('rev-parse HEAD:src'));
    for (const f of readdirSync(`${root}/build`).filter((n) => n.endsWith('.json')).sort()) {
      h.update(f).update(readFileSync(`${root}/build/${f}`));
    }
    return h.digest('hex').slice(0, 16);
  } catch { return null; }
}

/** A fixed ring, each fighter against the one 1 and 3 places ahead (wrapping): 20 fixtures, each fighter twice. */
export const RING = ['Henry', 'Rudolf', 'John', 'Woody', 'Deep', 'Davis', 'Dennis', 'Freeze', 'Louis', 'Firen'];
export const FIXTURES = RING.flatMap((f, i) => [[f, RING[(i + 1) % RING.length]], [f, RING[(i + 3) % RING.length]]]);
export const REPS = 2, DIFFICULTY = 'crazy';
/** A run shorter than this many ticks is not a game (muse B7: an empty ticks file was scored as a game). */
export const MIN_TICKS = 60;

/**
 * Which arm plays a fixture first: alternating in blocks of 5 fixtures, and the other way round in every even
 * repetition, so each fixture is played in both orders across two reps. (Part 2's formula added 20 fixtures a rep,
 * an even number of blocks, so rep 2 repeated rep 1's order on all 20: lf2-s11 Seats C and D.)
 */
export function armOrder(arms, i, rep) {
  return (Math.floor(i / 5) + (rep - 1)) % 2 === 0 ? arms : [...arms].reverse();
}

/** Two named shown arms, nothing else (no kept-baseline bypass). */
export function checkArms(arms) {
  if (!Array.isArray(arms) || arms.length !== 2) throw new Error('arms: exactly two');
  const names = new Set();
  for (const a of arms) {
    for (const k of ['name', 'model']) if (!a?.[k]) throw new Error(`arm ${JSON.stringify(a)} has no ${k}`);
    if ('baseline' in a || 'variant' in a || 'numbers' in a) throw new Error(`arm ${a.name}: baseline, variant and numbers are not arm settings (one shown copy)`);
    if (names.has(a.name)) throw new Error(`two arms named ${a.name}`);
    names.add(a.name);
  }
  if (arms[0].model === arms[1].model) throw new Error('both arms serve the same model');
  return arms;
}

/**
 * What a series is pinned to: each arm's model by name and by the content digest its server reports (`sha256` on
 * /health, vela_server.py), the fixtures, reps, seconds, difficulty, the student copy, and the renderer (the git tree
 * of the harness's src/, which writes every ask). A resume with any of them changed is refused (muse B9, B12).
 */
export function seriesSpec({ arms, reps = REPS, seconds, commit = null, renderer = null }) {
  return { arms: arms.map(({ name, model, sha256 = null, bf16 = null, compile = null }) => ({ name, model, sha256, bf16, compile })), fixtures: FIXTURES, reps,
    seconds: String(seconds), difficulty: DIFFICULTY, copy: `${VARIANT}/${NUMBERS}`, renderer, commit };
}

export function sameSpec(a, b) {
  const pick = ({ arms, fixtures, reps, seconds, difficulty, copy, renderer }) => JSON.stringify({ arms, fixtures, reps, seconds, difficulty, copy, renderer });
  return pick(a) === pick(b);
}

/** The pinned spec itself, checked before anything trusts it (muse B6): two arms, the 20 fixtures, 2 reps, CRAZY. */
export function checkSpec(spec) {
  checkArms(spec.arms);
  const why = [];
  if (JSON.stringify(spec.fixtures) !== JSON.stringify(FIXTURES)) why.push('fixtures are not the 20 of the ring');
  if (spec.reps !== REPS) why.push(`reps ${spec.reps}, not ${REPS}`);
  if (spec.difficulty !== DIFFICULTY) why.push(`difficulty ${spec.difficulty}`);
  if (spec.copy !== `${VARIANT}/${NUMBERS}`) why.push(`copy ${spec.copy}, not ${VARIANT}/${NUMBERS}`);
  if (spec.arms.some((a) => !a.sha256)) why.push('an arm has no model digest');
  // Both arms served alike, as CLAUDE.md asks of every student server (sol's review, 12-02).
  if (spec.arms.some((a) => !(a.bf16 && a.compile))) why.push('an arm is not served with --bf16 --compile');
  if (!spec.renderer) why.push('no renderer pinned');
  return why;
}

const parse = (l) => { try { return JSON.parse(l); } catch { return null; } };
export const readJournal = (file) => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map(parse).filter(Boolean) : []);
export const readManifest = (runsDir, run) => { try { return JSON.parse(readFileSync(`${runsDir}/${run}/manifest.json`, 'utf8')); } catch { return null; } };
// Tick rows that are rows: JSON objects with a numeric `tick` (sol's review: 60 non-JSON lines passed as a game).
const tickCount = (runsDir, run) => {
  try {
    return readFileSync(`${runsDir}/${run}/ticks.jsonl`, 'utf8').split('\n').filter((l) => {
      const r = parse(l);
      return r && typeof r === 'object' && Number.isFinite(r.tick);
    }).length;
  } catch { return 0; }
};
/** A run id is a run folder's own name (`2026-12-02T10-00-00`), so `0` and `./0` cannot name one run twice. */
export const RUN_ID = /^\d{4}-\d{2}-\d{2}T[\w-]+$/;

/** What is wrong with one journalled game, against its own manifest and ticks, or null. Used before journalling too. */
export function checkGame(r, spec, runsDir = 'runs') {
  const parts = (r.key ?? '').split('|');
  const [rep, fighter, vs, arm] = [Number(parts[0]), parts[1], parts[2], parts[3]];
  const pinned = spec.arms.find((a) => a.name === arm);
  if (parts.length !== 4 || !Number.isInteger(rep) || rep < 1 || rep > spec.reps) return `key ${r.key} is not rep|fighter|enemy|arm`;
  if (!spec.fixtures.some(([f, v]) => f === fighter && v === vs)) return `${fighter} v ${vs} is not a fixture`;
  if (!pinned) return `no arm ${arm}`;
  if (r.rep !== rep || r.fighter !== fighter || r.vs !== vs || r.arm !== arm) return `entry fields differ from its key ${r.key}`;
  if (!RUN_ID.test(r.run ?? '')) return `run id ${r.run} is not a run folder's name`;
  const m = readManifest(runsDir, r.run);
  if (!m) return 'no manifest';
  if (!['won', 'lost', 'time'].includes(m.loop?.outcome)) return `not finished (${m.loop?.outcome})`;
  if (m.character !== fighter || m.vs !== vs) return `fixture ${m.character} v ${m.vs}, not ${fighter} v ${vs}`;
  if (m.difficulty !== spec.difficulty) return `difficulty ${m.difficulty}, not ${spec.difficulty}`;
  if (m.student?.model !== pinned.model) return `played by ${m.student?.model}, not ${pinned.model}`;
  if (pinned.sha256 && m.student?.sha256 !== pinned.sha256) return `model digest ${m.student?.sha256 ?? 'missing'}, not the pinned one`;
  if (`${m.student?.variant}/${m.student?.numbers}` !== spec.copy) return `copy ${m.student?.variant}/${m.student?.numbers}, not ${spec.copy}`;
  if (typeof m.commit === 'string' && m.commit.endsWith('+dirty')) return `played from a modified harness (${m.commit})`;
  if (spec.renderer && m.renderer !== spec.renderer) return `renderer ${m.renderer ?? 'missing'}, not the pinned ${spec.renderer}`;
  if (pinned.bf16 != null && (m.student?.bf16 !== pinned.bf16 || m.student?.compile !== pinned.compile)) return 'served otherwise than pinned (bf16, compile)';
  const n = tickCount(runsDir, r.run);
  if (n < MIN_TICKS) return `${n} ticks: not a game`;
  return null;
}

/**
 * The games of a journal. The latest finished entry for each key stands (an earlier bad one replayed later is
 * superseded, muse B11); it is checked against its manifest and ticks (checkGame); a run id in more than one journal
 * line is a problem wherever it repeats (muse B10). Returns the good entries by key and the problems found.
 */
export function validGames(journal, spec, runsDir = 'runs') {
  const latest = new Map(), seenRun = new Map(), problems = [];
  journal.forEach((r, line) => {
    if (!r.run || (r.key ?? '').endsWith('#failed')) return;
    if (seenRun.has(r.run)) problems.push({ key: r.key, run: r.run, why: `run also in journal line ${seenRun.get(r.run) + 1}` });
    else seenRun.set(r.run, line);
    latest.set(r.key, r);
  });
  const good = new Map();
  for (const [key, r] of latest) {
    const why = checkGame(r, spec, runsDir);
    if (why) problems.push({ key, run: r.run, why }); else good.set(key, r);
  }
  return { good, problems };
}

/** Every key the spec needs: rep x fixture x arm. */
export function allKeys(spec) {
  const out = [];
  for (let rep = 1; rep <= spec.reps; rep++) for (const [f, vs] of spec.fixtures) for (const a of spec.arms) out.push(`${rep}|${f}|${vs}|${a.name}`);
  return out;
}

/** A short digest of the notes a report lists: --notes-reviewed must quote it, so it names what was read (muse B13). */
export const notesDigest = (notes) => createHash('sha256').update(JSON.stringify(notes)).digest('hex').slice(0, 12);
