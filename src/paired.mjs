import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
import { VARIANT, NUMBERS } from './state/student.mjs';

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

export const RING = ['Henry', 'Rudolf', 'John', 'Woody', 'Deep', 'Davis', 'Dennis', 'Freeze', 'Louis', 'Firen'];
export const FIXTURES = RING.flatMap((f, i) => [[f, RING[(i + 1) % RING.length]], [f, RING[(i + 3) % RING.length]]]);
export const REPS = 2, DIFFICULTY = 'crazy';
export const MIN_TICKS = 60;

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

export function seriesSpec({ arms, reps = REPS, seconds, commit = null, renderer = null }) {
  return { arms: arms.map(({ name, model, sha256 = null, bf16 = null, compile = null }) => ({ name, model, sha256, bf16, compile })), fixtures: FIXTURES, reps,
    seconds: String(seconds), difficulty: DIFFICULTY, copy: `${VARIANT}/${NUMBERS}`, renderer, commit };
}

const PINS = ['sha256', 'bf16', 'compile'];
export function sameSpec(a, b) {
  const pick = ({ arms, fixtures, reps, seconds, difficulty, copy, renderer }) => JSON.stringify({ arms: arms.map(({ name, model }) => ({ name, model })), fixtures, reps, seconds, difficulty, copy, renderer });
  if (pick(a) !== pick(b)) return false;
  return a.arms.every((x, i) => PINS.every((k) => x[k] == null || b.arms[i][k] == null || x[k] === b.arms[i][k]));
}

export function mergePins(pinned, spec) {
  return { ...pinned, arms: pinned.arms.map((x, i) => (x.sha256 ? x : { ...x, ...Object.fromEntries(PINS.map((k) => [k, spec.arms[i][k]])) })) };
}

export function checkSpec(spec, { partial = false } = {}) {
  checkArms(spec.arms);
  const why = [];
  if (partial) {
    const served = spec.arms.filter((a) => a.sha256);
    if (!served.length) why.push('no arm served yet');
    if (served.some((a) => !(a.bf16 && a.compile))) why.push('an arm is not served with bf16 and compile');
    spec = { ...spec, arms: spec.arms.map((a) => (a.sha256 ? a : { ...a, sha256: 'later', bf16: true, compile: true })) };
  }
  if (JSON.stringify(spec.fixtures) !== JSON.stringify(FIXTURES)) why.push('fixtures are not the 20 of the ring');
  if (spec.reps !== REPS) why.push(`reps ${spec.reps}, not ${REPS}`);
  if (spec.difficulty !== DIFFICULTY) why.push(`difficulty ${spec.difficulty}`);
  if (spec.copy !== `${VARIANT}/${NUMBERS}`) why.push(`copy ${spec.copy}, not ${VARIANT}/${NUMBERS}`);
  if (spec.arms.some((a) => !a.sha256)) why.push('an arm has no model digest');
  if (spec.arms.some((a) => !(a.bf16 && a.compile))) why.push('an arm is not served with --bf16 --compile');
  if (!spec.renderer) why.push('no renderer pinned');
  return why;
}

const parse = (l) => { try { return JSON.parse(l); } catch { return null; } };
export const readJournal = (file) => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map(parse).filter(Boolean) : []);
export const readManifest = (runsDir, run) => { try { return JSON.parse(readFileSync(`${runsDir}/${run}/manifest.json`, 'utf8')); } catch { return null; } };
const tickCount = (runsDir, run) => {
  try {
    return readFileSync(`${runsDir}/${run}/ticks.jsonl`, 'utf8').split('\n').filter((l) => {
      const r = parse(l);
      return r && typeof r === 'object' && Number.isFinite(r.tick);
    }).length;
  } catch { return 0; }
};
export const RUN_ID = /^\d{4}-\d{2}-\d{2}T[\w-]+$/;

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

export function allKeys(spec) {
  const out = [];
  for (let rep = 1; rep <= spec.reps; rep++) for (const [f, vs] of spec.fixtures) for (const a of spec.arms) out.push(`${rep}|${f}|${vs}|${a.name}`);
  return out;
}

export const notesDigest = (notes) => createHash('sha256').update(JSON.stringify(notes)).digest('hex').slice(0, 12);
