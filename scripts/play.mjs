/**
 * Puts the harness in control of a fighter.
 *
 *   node scripts/play.mjs --name Henry --seconds 120
 *   node scripts/play.mjs --name Henry --video   # also records game.mkv (src/capture/recorder.mjs)
 *   node scripts/play.mjs --name Henry --policy force --move shoot
 *   node scripts/play.mjs --name Henry --prompt v7   # how the asks are written, v7 only (src/state/prompt.mjs)
 *
 * Drex plays by default; `--policy force` answers one move whenever it is
 * offered. The run lands in `runs/<id>/` with one tick row per
 * frame and one judgement row per decision, including the ones that missed.
 *
 * Needs a match already running with that fighter in the harness's slot, and
 * the slot's keys bound — see `scripts/bind-keys.mjs`.
 */

import { connect } from '../src/cdp/client.mjs';
import { openEntityPool } from '../src/state/entities.mjs';
import { keyboard, readBindings } from '../src/executor/keyboard.mjs';
import { runLoop, DECIDE_EVERY_MS, STALE_MS, MAX_IN_FLIGHT } from '../src/executor/loop.mjs';
import { drexPolicy, forcePolicy } from '../src/executor/policies.mjs';
import { profileFor } from '../src/lf2data/tables.mjs';
import { openRun } from '../src/telemetry/log.mjs';
import { menuState, DIFFICULTY } from '../src/executor/setup.mjs';
import { createClient } from '../src/drex/client.mjs';
import { startMatch } from '../src/executor/match.mjs';
import { createOverlay } from '../src/executor/overlay.mjs';
import { startRecording } from '../src/capture/recorder.mjs';
import { arg, has, loadApiKey, takeDriveLock } from '../src/cli.mjs';
import { setPromptVersion, promptVersion } from '../src/state/prompt.mjs';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { execSync } from 'node:child_process';

/** Models kept only to compare against (LEDGER, model weights): played only with `--baseline <model folder>`. */
const BASELINES = ['r7Y'];
const name = arg('name');
if (!name) throw new Error('--name <fighter> is required');
const kind = arg('policy', 'drex');
if (kind !== 'drex' && kind !== 'force') throw new Error(`unknown --policy ${kind}; drex or force`);
const seconds = Number(arg('seconds', 60));
const hz = Number(arg('hz', 30));
const decideEveryMs = Number(arg('decide-ms', DECIDE_EVERY_MS));
const staleMs = Number(arg('stale-ms', STALE_MS));
const inFlightMax = Number(arg('in-flight', MAX_IN_FLIGHT));
setPromptVersion(arg('prompt', 'v7'));
// The code a run was played with, so runs are grouped by commit rather than
// by flags; a checkout with local changes is marked "+dirty".
const gitCommit = () => {
  try {
    const head = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
    const dirty = execSync('git status --porcelain -- src scripts', { encoding: 'utf8' }).trim();
    return dirty ? `${head}+dirty` : head;
  } catch { return null; }
};

const profile = profileFor(name);
if (!profile) throw new Error(`no profile for ${name}`);

// One harness per game. A batch stopped from outside left its play.mjs
// running, a second one started beside it, and both drove Henry at once
// (2026-09-25T04-25-34 and 04-25-35; 04-27-43 had two writers in one run).
takeDriveLock('play.mjs');

let policy;
let client = null;
let servedModel = null;
if (kind === 'drex') {
  loadApiKey();
  client = createClient(has('deadline-ms') ? { deadlineMs: Number(arg('deadline-ms')) } : {});
  // Games are played by the local student only; a hosted model is for offline relabelling (council lf2-s8 D5).
  if (client.audience !== 'student') throw new Error(`live play is the local student only (DREX_PROVIDER=local, the default), not ${client.provider}`);
  // A kept baseline plays only when named (the user, 2026-12-01: keep r7Y "as a baseline you have to name"), so a
  // game meant for a part 2 student never runs on it by accident. The server says which model it serves on /health.
  // Fails closed (lf2-s10, Seat C): no answer from /health, a model other than --expect-model, or a student copy other
  // than the one the model was trained on stops the game before it starts.
  const served = await fetch(`${process.env.STUDENT_URL ?? 'http://127.0.0.1:8090'}/health`).then((r) => r.json()).catch(() => null);
  if (!served?.model) throw new Error('the student server did not say which model it serves (/health); start it or update vela_server.py');
  if (BASELINES.some((b) => served.model.startsWith(b)) && arg('baseline') !== served.model) {
    throw new Error(`the server is serving ${served.model}, a kept baseline; pass --baseline ${served.model} to play it`);
  }
  if (has('expect-model') && arg('expect-model') !== served.model) throw new Error(`expected model ${arg('expect-model')}, the server serves ${served.model}`);
  const { VARIANT, NUMBERS } = await import('../src/state/student.mjs');
  // One copy now, shown (2026-12-02): a model trained on another copy cannot play.
  if (served.variant !== VARIANT || served.numbers !== NUMBERS) {
    throw new Error(`${served.model} was trained on the ${served.variant}/${served.numbers} copy; the harness has only ${VARIANT}/${NUMBERS}`);
  }
  servedModel = served;
  policy = drexPolicy(client, profile);
} else {
  policy = forcePolicy(arg('move', 'shoot'));
}

const cdp = await connect();
const pool = await openEntityPool(cdp);
// Read the slot's real keys. Guessing them costs a whole run: the presses land
// nowhere, the fighter never moves, and the log still reports each action.
const keys = await readBindings(cdp, 'P4');
console.log(`P4 keys: ${Object.entries(keys).map(([s, k]) => `${s}=${k}`).join(' ')}`);
const kb = keyboard(cdp, keys);

// Everything that can be done before the fight starts is done now: the panel
// goes up, and the connection to Drex is opened while the match loads and the
// input is checked, so the first decision is a warm one.
const overlay = createOverlay(cdp, { enabled: !has('no-overlay') });
await overlay.install();
const warming = client?.warm().then((ms) => console.log(`drex warm in ${ms} ms`)).catch(() => {});

const level = (await menuState(cdp).catch(() => null))?.difficulty;
const difficulty = Object.keys(DIFFICULTY).find((k) => DIFFICULTY[k] === level) ?? 'unknown';
const run = openRun({ meta: { label: arg('label', `${kind}-${name}`), policy: kind, character: name,
                              archetype: profile.archetype, difficulty, hz, decideEveryMs, inFlightMax, seconds,
                              prompt: promptVersion(),
                              commit: gitCommit(), keys } });

// Started before the match and the input check: ffmpeg takes about 0.5 s to
// start and slows the reads while its encoder comes up, which, started after
// them, held the first tick to 1.3-2.4 s into the fight against 0.7-0.9 s
// without video (runs 2026-10-13 to 10-16).
const recording = has('video') ? await startRecording(run.dir, { cdp }) : null;

// Opened before the checks below, so a failed check closes the run and ends ffmpeg too.
let stopping = false;
const stop = async (code = 0, aborted = null) => {
  if (stopping) return; stopping = true;
  if (aborted) console.error(aborted);
  await kb.releaseAll();
  await overlay.remove();
  await recording?.stop();
  await run.close({ ...(recording && { video: recording.info }), ...(aborted && { aborted }) });
  await cdp.close();
  process.exit(code);
};
process.on('SIGINT', () => stop());

// --fresh restarts the match first, so a run is never half a corpse.
if (has('fresh')) {
  const alive = await startMatch(cdp, pool, { attack: keys.attack });
  if (!alive) await stop(1, 'could not start a fresh match');
  console.log(`fresh match: ${alive.map((f) => f.name).join(', ')}`);
}

// Whether the fighter is listening is proved inside the loop, from the first
// frames our keys make (see INPUT_PROOF_TICKS); scripts/prove-input.mjs tests
// each key on its own.
await warming;

console.log(`${name} (${profile.archetype}) under ${kind} on ${difficulty}, ${seconds}s → ${run.dir}`);
console.log('ctrl-c releases the keys and closes the run\n');

let lastShown = '';
const counts = await runLoop({
  cdp, pool, kb, run, name, policy, overlay, hz, decideEveryMs, seconds, staleMs, inFlightMax, keys,
  noSync: has('no-sync'), verifyInput: !has('no-verify'),
  onTick: ({ arena, action, source }) => {
    const line = `${source.padEnd(9)} ${action.padEnd(24)} hp ${String(arena.me.hp).padStart(4)}  mp ${String(arena.me.mp).padStart(4)}  nearest ${Math.round(arena.nearest)}`;
    if (line !== lastShown) { console.log(line); lastShown = line; }
  },
});

await kb.releaseAll();
await recording?.stop();
if (!has('keep-overlay')) await overlay.remove();
// The newest earlier run that recorded which model answered, to say when it changed.
const lastModels = () => {
  for (const d of readdirSync('runs').filter((d) => /^\d{4}-/.test(d)).sort().reverse()) {
    const f = `runs/${d}/manifest.json`;
    if (d === run.id || !existsSync(f)) continue;
    const m = JSON.parse(readFileSync(f, 'utf8')).drex?.models;
    if (m && Object.keys(m).length) return m;
  }
  return null;
};
const before = client ? lastModels() : null;
const models = client ? { ...client.usage.models } : null;
const manifest = await run.close({ vs: counts.vs, loop: counts, ...(recording && { video: recording.info }),
  ...(client && { drex: { models, budgetWaits: client.usage.budgetWaits } }), ...(servedModel && { student: servedModel }) });
await cdp.close();

console.log(`\n${counts.ticks} ticks, ${counts.decisions} decisions, ${counts.misses} missed, `
  + `${counts.stale} stale, ${counts.reflexes} reflex ticks, ${counts.bursts} bursts, ${counts.dead} dead ticks, `
  + `${counts.defused} specials defused — ${counts.outcome}`);
console.log(`run: ${run.dir} (${manifest.counts.judgements} judgement rows)`);
if (counts.timing) console.log(`loop: ${JSON.stringify(counts.timing)}`);
if (models) {
  const names = (m) => Object.keys(m).sort().join(', ');
  console.log(`drex: ${Object.entries(models).map(([k, n]) => `${k} (${n})`).join(', ') || 'no answers'}`);
  if (before && Object.keys(models).length && names(before) !== names(models)) {
    console.log(`MODEL CHANGED: ${names(before)} → ${names(models)} — compare with: node scripts/replay-asks.mjs runs/<id> --n 200`);
  }
}
// Anything that could hurt, moved in play, and was never read.
const blind = counts.coverage?.blind ?? [];
console.log(blind.length
  ? `BLIND SPOTS: ${blind.map((b) => `${b.name} (type ${b.type}, ${b.notOurs} ticks unread, first at tick ${b.firstTick})`).join('; ')}`
  : 'blind spots: none');
// Out of credit, a refused key or a malformed request: the game stopped early
// and a batch should stop with it.
if (counts.error) { console.error(`stopped: ${counts.error}`); process.exit(4); }
