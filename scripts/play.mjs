
import { connect } from '../src/cdp/client.mjs';
import { openEntityPool } from '../src/state/entities.mjs';
import { keyboard, readBindings } from '../src/executor/keyboard.mjs';
import { runLoop, DECIDE_EVERY_MS, STALE_MS, MAX_IN_FLIGHT } from '../src/executor/loop.mjs';
import { studentPolicy, forcePolicy } from '../src/executor/policies.mjs';
import { profileFor } from '../src/lf2data/tables.mjs';
import { rendererPin } from '../src/paired.mjs';
import { openRun } from '../src/telemetry/log.mjs';
import { menuState, DIFFICULTY } from '../src/executor/setup.mjs';
import { createClient } from '../src/student/client.mjs';
import { startMatch } from '../src/executor/match.mjs';
import { createOverlay } from '../src/executor/overlay.mjs';
import { startRecording } from '../src/capture/recorder.mjs';
import { arg, has, takeDriveLock } from '../src/cli.mjs';
import { setPromptVersion, promptVersion } from '../src/state/prompt.mjs';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { execSync } from 'node:child_process';

const name = arg('name');
if (!name) throw new Error('--name <fighter> is required');
const kind = arg('policy', 'student');
if (kind !== 'student' && kind !== 'force') throw new Error(`unknown --policy ${kind}; student or force`);
const seconds = Number(arg('seconds', 60));
const hz = Number(arg('hz', 30));
const decideEveryMs = Number(arg('decide-ms', DECIDE_EVERY_MS));
const staleMs = Number(arg('stale-ms', STALE_MS));
const inFlightMax = MAX_IN_FLIGHT;
setPromptVersion(arg('prompt', 'v7'));
const gitCommit = () => {
  try {
    const head = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
    const dirty = execSync('git status --porcelain -- src scripts', { encoding: 'utf8' }).trim();
    return dirty ? `${head}+dirty` : head;
  } catch { return null; }
};

const profile = profileFor(name);
if (!profile) throw new Error(`no profile for ${name}`);

takeDriveLock('play.mjs');

let policy;
let client = null;
let servedModel = null;
if (kind === 'student') {
  client = createClient(has('deadline-ms') ? { deadlineMs: Number(arg('deadline-ms')) } : {});
  const served = await fetch(`${process.env.STUDENT_URL ?? 'http://127.0.0.1:8090'}/health`).then((r) => r.json()).catch(() => null);
  if (!served?.model) throw new Error('the student server did not say which model it serves (/health); start it or update vela_server.py');
  if (has('expect-model') && arg('expect-model') !== served.model) throw new Error(`expected model ${arg('expect-model')}, the server serves ${served.model}`);
  const { VARIANT, NUMBERS } = await import('../src/state/student.mjs');
  if (served.variant !== VARIANT || served.numbers !== NUMBERS) {
    throw new Error(`${served.model} was trained on the ${served.variant}/${served.numbers} copy; the harness has only ${VARIANT}/${NUMBERS}`);
  }
  servedModel = served;
  policy = studentPolicy(client, profile);
} else {
  policy = forcePolicy(arg('move', 'shoot'));
}

const cdp = await connect();
const pool = await openEntityPool(cdp);
const keys = await readBindings(cdp, 'P4');
console.log(`P4 keys: ${Object.entries(keys).map(([s, k]) => `${s}=${k}`).join(' ')}`);
const kb = keyboard(cdp, keys);

const overlay = createOverlay(cdp, { enabled: !has('no-overlay') });
await overlay.install();
const warming = client?.warm().then((ms) => console.log(`student warm in ${ms} ms`)).catch(() => {});

const level = (await menuState(cdp).catch(() => null))?.difficulty;
const difficulty = Object.keys(DIFFICULTY).find((k) => DIFFICULTY[k] === level) ?? 'unknown';
const run = openRun({ meta: { label: arg('label', `${kind}-${name}`), policy: kind, character: name,
                              archetype: profile.archetype, difficulty, hz, decideEveryMs, inFlightMax, seconds,
                              prompt: promptVersion(),
                              commit: gitCommit(), renderer: rendererPin(), keys } });

const recording = has('video') ? await startRecording(run.dir, { cdp }) : null;

const warnValidity = (manifest) => {
  if (!manifest.valid.valid) console.error(`*** INVALID GAME RECORDING: ${manifest.valid.reasons.join(', ')} (loop ${manifest.valid.hz} Hz, longest slow stretch ${manifest.valid.longestLowRateMs} ms) ***`);
};

let stopping = false;
const stop = async (code = 0, aborted = null) => {
  if (stopping) return; stopping = true;
  if (aborted) console.error(aborted);
  await kb.releaseAll();
  await overlay.remove();
  await recording?.stop();
  warnValidity(await run.close({ ...(recording && { video: recording.info }), ...(aborted && { aborted }) }));
  await cdp.close();
  process.exit(code);
};
process.on('SIGINT', () => stop());

await warming;

// A recorded game always restarts the round once the recorder runs. A batch sets the round up first (menu.mjs), so
// without this our fighter stood there while the recorder started: 30 of the 51 recorded games up to 12-20 began
// late, for 1,415 HP (the owner, 12-23: "yeah this needs fixing"; a8c328f fixed it for --fresh only).
if (has('fresh') || recording) {
  await overlay.restarting(true);
  const alive = await startMatch(cdp, pool, { attack: keys.attack, force: !!recording });
  await overlay.restarting(false);
  if (!alive) await stop(1, 'could not start a fresh match');
  console.log(`fresh match: ${alive.map((f) => f.name).join(', ')}`);
}

console.log(`${name} (${profile.archetype}) under ${kind} on ${difficulty}, ${seconds}s → ${run.dir}`);
console.log('ctrl-c releases the keys and closes the run\n');

let lastShown = '';
let forcedFired = false;
const counts = await runLoop({
  cdp, pool, kb, run, name, policy, overlay, hz, decideEveryMs, seconds, staleMs, keys,
  noSync: has('no-sync'), verifyInput: !has('no-verify'),
  onTick: ({ arena, action, source }) => {
    if (kind === 'force' && source === 'force' && action === arg('move', 'shoot')) forcedFired = true;
    const line = `${source.padEnd(9)} ${action.padEnd(24)} hp ${String(arena.me.hp).padStart(4)}  mp ${String(arena.me.mp).padStart(4)}  nearest ${Math.round(arena.nearest)}`;
    if (line !== lastShown) { console.log(line); lastShown = line; }
  },
});

await kb.releaseAll();
await recording?.stop();
if (!has('keep-overlay')) await overlay.remove();
const lastModels = () => {
  for (const d of readdirSync('runs').filter((d) => /^\d{4}-/.test(d)).sort().reverse()) {
    const f = `runs/${d}/manifest.json`;
    if (d === run.id || !existsSync(f)) continue;
    const old = JSON.parse(readFileSync(f, 'utf8'));
    const m = (old.asks ?? old.drex)?.models;
    if (m && Object.keys(m).length) return m;
  }
  return null;
};
const before = client ? lastModels() : null;
const models = client ? { ...client.usage.models } : null;
const manifest = await run.close({ vs: counts.vs, loop: counts, ...(recording && { video: recording.info }),
  ...(client && { asks: { models, budgetWaits: client.usage.budgetWaits } }), ...(servedModel && { student: servedModel }) });
await cdp.close();

warnValidity(manifest);

console.log(`\n${counts.ticks} ticks, ${counts.decisions} decisions, ${counts.misses} missed, `
  + `${counts.stale} stale, ${counts.reflexes} reflex ticks, ${counts.dead} dead ticks, `
  + `${counts.defused} specials defused — ${counts.outcome}`);
console.log(`run: ${run.dir} (${manifest.counts.judgements} judgement rows)`);
if (counts.timing) console.log(`loop: ${JSON.stringify(counts.timing)}`);
if (models) {
  const names = (m) => Object.keys(m).sort().join(', ');
  console.log(`student: ${Object.entries(models).map(([k, n]) => `${k} (${n})`).join(', ') || 'no answers'}`);
  if (before && Object.keys(models).length && names(before) !== names(models)) {
    console.log(`MODEL CHANGED: ${names(before)} → ${names(models)} — compare with: node scripts/replay-asks.mjs runs/<id> --n 200`);
  }
}
const blind = counts.coverage?.blind ?? [];
console.log(blind.length
  ? `BLIND SPOTS: ${blind.map((b) => `${b.name} (type ${b.type}, ${b.notOurs} ticks unread, first at tick ${b.firstTick})`).join('; ')}`
  : 'blind spots: none');
if (counts.error) { console.error(`stopped: ${counts.error}`); process.exit(4); }
if (kind === 'force' && !forcedFired) {
  console.error(`force policy: ${arg('move', 'shoot')} never fired — the move never became available`);
  process.exit(5);
}
