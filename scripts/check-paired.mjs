/**
 * Checks the paired game test's rules (housekeeping-1202.md C2) on a mocked runs folder; no game, no server.
 *   node scripts/check-paired.mjs
 */
import { mkdtempSync, mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { FIXTURES, armOrder, checkArms, seriesSpec, sameSpec, validGames, allKeys, readJournal } from '../src/paired.mjs';

let bad = 0;
const ok = (cond, what) => { console.log(`${cond ? 'ok ' : 'BAD'} ${what}`); if (!cond) bad++; };
const throws = (f) => { try { f(); return false; } catch { return true; } };
const arms = [{ name: 'challenger', url: 'u1', model: 'new-a' }, { name: 'control', url: 'u2', model: 'r8-plain-shown-bf16' }];

// Order: every fixture is played in both orders across reps 1 and 2.
const first = (i, rep) => armOrder(arms, i, rep)[0].name;
ok(FIXTURES.every((_, i) => first(i, 1) !== first(i, 2)), 'rep 2 reverses the arm order on all 20 fixtures');
ok(FIXTURES.filter((_, i) => first(i, 1) === 'challenger').length === 10, 'rep 1: each arm first on 10 fixtures');

// Arms.
ok(throws(() => checkArms([arms[0]])), 'one arm refused');
ok(throws(() => checkArms([arms[0], { ...arms[1], baseline: true }])), 'a baseline flag refused');
ok(throws(() => checkArms([arms[0], { ...arms[1], numbers: 'legacy' }])), 'a per-arm copy refused');
ok(throws(() => checkArms([arms[0], { ...arms[1], model: 'new-a' }])), 'two arms on one model refused');
ok(!throws(() => checkArms(arms)), 'two named shown arms accepted');

// Pinning.
const spec = seriesSpec({ arms, reps: 2, seconds: 300, commit: 'abc' });
ok(sameSpec(spec, seriesSpec({ arms, reps: 2, seconds: '300', commit: 'def' })), 'a new commit alone resumes');
ok(!sameSpec(spec, seriesSpec({ arms, reps: 3, seconds: 300 })), 'other reps refused');
ok(!sameSpec(spec, seriesSpec({ arms: [arms[0], { ...arms[1], model: 'r7Y-bf16' }], reps: 2, seconds: 300 })), 'another model refused');

// A mocked runs folder: every game of the series, then broken entries.
const dir = mkdtempSync(`${tmpdir()}/paired-`);
const label = 'mock';
writeFileSync(`${dir}/paired-${label}.series.json`, JSON.stringify(spec));
let k = 0;
const game = (key, { arm, fighter, vs, rep }, over = {}) => {
  const run = over.run ?? `2026-12-02T00-00-${String(k++).padStart(4, '0')}`;
  if (!over.reuse) {
    mkdirSync(`${dir}/${run}`, { recursive: true });
    const model = over.model ?? arms.find((a) => a.name === arm).model;
    writeFileSync(`${dir}/${run}/manifest.json`, JSON.stringify({ character: fighter, vs, loop: { outcome: over.outcome ?? 'won' }, student: { model, numbers: 'shown' } }));
    writeFileSync(`${dir}/${run}/ticks.jsonl`, [JSON.stringify({ me: { hp: 500 }, threats: [{ slot: 1, hp: 500 }] }), JSON.stringify({ me: { hp: 400 }, threats: [{ slot: 1, hp: 0 }] })].join('\n') + '\n');
    writeFileSync(`${dir}/${run}/notes.jsonl`, over.note ? JSON.stringify({ note: over.note }) + '\n' : '');
  }
  appendFileSync(`${dir}/paired-${label}.jsonl`, JSON.stringify({ key, rep, fighter, vs, arm, run }) + '\n');
  return run;
};
const keys = allKeys(spec);
ok(keys.length === 80, 'the series needs 80 games');
const parts = (key) => { const [rep, fighter, vs, arm] = key.split('|'); return { rep: Number(rep), fighter, vs, arm }; };
const report = (...extra) => spawnSync(process.execPath, ['scripts/paired-report.mjs', '--label', label, '--runs', dir, ...extra], { encoding: 'utf8' });

for (const key of keys.slice(0, 79)) game(key, parts(key), key === keys[3] ? { note: 'Henry stood still' } : {});
let r = report('--notes-reviewed');
ok(r.status === 1 && /1 of 80 games missing/.test(r.stderr), 'a series one game short is not valid');
game(keys[79], parts(keys[79]));
r = report();
ok(r.status === 1 && /notes not reviewed \(1 notes/.test(r.stderr), 'a complete series is not valid before its notes are read');
r = report('--notes-reviewed');
ok(r.status === 0 && JSON.parse(r.stdout).valid === true, 'complete, checked and notes read: valid');

// Broken journal entries: each is caught and the key counts as missing again.
const rerun = (key, over) => { game(key, parts(key), over); return validGames(readJournal(`${dir}/paired-${label}.jsonl`), spec, dir); };
let v = rerun(keys[0], { model: 'r7Y-bf16' });
ok(v.problems.some((p) => p.key === keys[0] && /played by r7Y-bf16/.test(p.why)), 'a game played by another model is caught');
v = rerun(keys[2], { outcome: 'crashed' });
ok(v.problems.some((p) => p.key === keys[2] && /not finished/.test(p.why)), 'an unfinished game is caught');
// The same fixture and arm in rep 2 (keys[47] is keys[7] one rep later) claiming rep 1's run: only the duplicate check sees it.
const reused = readJournal(`${dir}/paired-${label}.jsonl`).find((e) => e.key === keys[7]).run;
v = rerun(keys[47], { run: reused, reuse: true });
ok(v.problems.some((p) => p.key === keys[47] && /also claimed/.test(p.why)), 'a run claimed by two games is caught');
r = report('--notes-reviewed');
ok(r.status === 1 && /fail their manifest check/.test(r.stderr), 'a report with caught entries is not valid');

console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
