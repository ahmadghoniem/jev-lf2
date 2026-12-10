import { mkdtempSync, mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { FIXTURES, checkArms, seriesSpec, sameSpec, checkSpec, validGames, allKeys, readJournal } from '../src/paired.mjs';
import { sameSeries, mergePins, checkStarted } from './series-pins.mjs';
import { VARIANT, NUMBERS } from '../src/state/student.mjs';

let bad = 0;
const ok = (cond, what) => { console.log(`${cond ? 'ok ' : 'BAD'} ${what}`); if (!cond) bad++; };
const throws = (f) => { try { f(); return false; } catch { return true; } };
const arms = [{ name: 'challenger', url: 'u1', model: 'new-a', sha256: 'aaa', bf16: true, compile: true },
  { name: 'control', url: 'u2', model: 't5-plain-bf16', sha256: 'bbb', bf16: true, compile: true }];

ok(throws(() => checkArms([arms[0]])), 'one arm refused');
ok(throws(() => checkArms([arms[0], { ...arms[1], model: 'new-a' }])), 'two arms on one model refused');
ok(!throws(() => checkArms(arms)), 'two named shown arms accepted');

const spec = seriesSpec({ arms, seconds: 300, commit: 'abc', renderer: 'tree1' });
ok(sameSpec(spec, seriesSpec({ arms, seconds: '300', commit: 'def', renderer: 'tree1' })), 'a new commit with the same renderer resumes');
ok(!sameSpec(spec, seriesSpec({ arms, seconds: 300, renderer: 'tree2' })), 'B12: a changed renderer (src/) refused');
ok(!sameSpec(spec, seriesSpec({ arms: [arms[0], { ...arms[1], sha256: 'ccc' }], seconds: 300, renderer: 'tree1' })), 'B9: the same folder name with other weights refused');
ok(!sameSpec(spec, seriesSpec({ arms, reps: 3, seconds: 300, renderer: 'tree1' })), 'other reps refused');
ok(checkSpec({ ...spec, reps: 1 }).length > 0, 'B6: a spec with 1 rep fails its check');
ok(checkSpec({ ...spec, fixtures: FIXTURES.slice(0, 10) }).length > 0, 'B6: a spec with fewer fixtures fails its check');
ok(checkSpec(seriesSpec({ arms: [arms[0], { ...arms[1], compile: false }], seconds: 300, renderer: 'tree1' })).length > 0, 'an arm served without --compile fails the check');
const half = seriesSpec({ arms: [arms[0], { name: 'control', model: 't5-plain-bf16' }], seconds: 300, renderer: 'tree1' });
ok(checkStarted(half).length === 0 && checkSpec(half).length > 0, 'one student at a time: the series starts with one arm served, the report needs both');
ok(sameSeries(half, spec) && mergePins(half, spec).arms[1].sha256 === 'bbb', 'the second arm is pinned when its turn comes');
ok(!sameSeries(spec, { ...half, arms: [{ ...arms[0], sha256: 'zzz' }, half.arms[1]] }), 'a served arm with other weights refused');
ok(!sameSeries(spec, seriesSpec({ arms, seconds: 300, renderer: 'tree2' })), 'a changed renderer refused on resume');

const label = 'mock';
const dir = mkdtempSync(`${tmpdir()}/paired-`);
writeFileSync(`${dir}/paired-${label}.series.json`, JSON.stringify(spec));
let k = 0;
const ticks = (n) => Array.from({ length: n }, (_, i) => JSON.stringify(i === 0 ? { tick: i, me: { hp: 500 }, threats: [{ slot: 1, hp: 500 }] } : { tick: i, me: { hp: 400 }, threats: [{ slot: 1, hp: 0 }] })).join('\n') + '\n';
const parts = (key) => { const [rep, fighter, vs, arm] = key.split('|'); return { rep: Number(rep), fighter, vs, arm }; };
const game = (key, over = {}) => {
  const p = { ...parts(key), ...(over.fields ?? {}) };
  const run = over.run ?? `2026-12-02T00-00-${String(k++).padStart(4, '0')}`;
  if (!over.reuse) {
    mkdirSync(`${dir}/${run}`, { recursive: true });
    const a = arms.find((x) => x.name === p.arm) ?? arms[0];
    writeFileSync(`${dir}/${run}/manifest.json`, JSON.stringify({ character: over.character ?? p.fighter, vs: p.vs, difficulty: over.difficulty ?? 'crazy',
      commit: over.commit ?? 'abc', renderer: 'renderer' in over ? over.renderer : 'tree1', loop: { outcome: over.outcome ?? 'won' },
      student: { model: over.model ?? a.model, sha256: over.sha ?? a.sha256, variant: over.variant ?? VARIANT, numbers: NUMBERS, bf16: true, compile: over.compile ?? true } }));
    writeFileSync(`${dir}/${run}/ticks.jsonl`, over.ticks ?? ticks(100));
    writeFileSync(`${dir}/${run}/notes.jsonl`, over.note ? JSON.stringify({ note: over.note }) + '\n' : '');
  }
  appendFileSync(`${dir}/paired-${label}.jsonl`, JSON.stringify({ key, ...p, run }) + '\n');
  return run;
};
const keys = allKeys(spec);
const report = (...extra) => spawnSync(process.execPath, ['scripts/paired-report.mjs', '--label', label, '--runs', dir, ...extra], { encoding: 'utf8' });
const digestFrom = (r) => /--notes-reviewed (\w+)/.exec(r.stderr)?.[1];

for (const key of keys.slice(0, 79)) game(key, key === keys[3] ? { note: 'Henry stood still' } : {});
let r = report();
ok(r.status === 1 && /1 of 80 games missing/.test(r.stderr), 'a series one game short is not valid');
game(keys[79]);
r = report();
ok(r.status === 1 && /notes not reviewed \(1 notes/.test(r.stderr), 'a complete series is not valid before its notes are read');
r = report('--notes-reviewed', 'yes');
ok(r.status === 1 && /notes not reviewed/.test(r.stderr), 'B13: a bare --notes-reviewed is not enough; it must quote the digest');
const digest = digestFrom(r);
r = report('--notes-reviewed', digest);
ok(r.status === 0 && JSON.parse(r.stdout).valid === true && JSON.parse(r.stdout).pairs === 40, 'complete, checked and notes read (digest quoted): valid, 40 pairs');

const check = () => validGames(readJournal(`${dir}/paired-${label}.jsonl`), spec, dir);
const caught = (key, re) => check().problems.some((p) => p.key === key && re.test(p.why));
game(keys[0], { model: 't5-loop-head-bf16' });
ok(caught(keys[0], /played by t5-loop-head-bf16/), 'a game played by another model is caught');
game(keys[0]);
ok(!check().problems.some((p) => p.key === keys[0]), 'B11: replayed with a good run, the key is good again');
game(keys[1], { sha: 'zzz' }); ok(caught(keys[1], /model digest/), 'B9: other weights under the pinned folder name are caught'); game(keys[1]);
game(keys[2], { outcome: 'crashed' }); ok(caught(keys[2], /not finished/), 'an unfinished game is caught'); game(keys[2]);
game(keys[4], { difficulty: 'easy' }); ok(caught(keys[4], /difficulty easy/), 'B8: a game on EASY is caught'); game(keys[4]);
game(keys[5], { variant: 'legacy' }); ok(caught(keys[5], /copy legacy/), 'B8: a game on another copy is caught'); game(keys[5]);
game(keys[6], { ticks: '' }); ok(caught(keys[6], /not a game/), 'B7: an empty ticks file is caught'); game(keys[6]);
game(keys[8], { commit: 'abc+dirty' }); ok(caught(keys[8], /modified harness/), 'a game from a modified harness is caught'); game(keys[8]);
game(keys[10], { ticks: 'x\n'.repeat(80) }); ok(caught(keys[10], /not a game/), 'sol: 80 non-JSON tick lines are not a game'); game(keys[10]);
game(keys[11], { renderer: null }); ok(caught(keys[11], /renderer/), 'sol: a game with no renderer in its manifest is caught'); game(keys[11]);
game(keys[12], { renderer: 'tree2' }); ok(caught(keys[12], /renderer/), 'a game rendered by another tree is caught'); game(keys[12]);
game(keys[13], { compile: false }); ok(caught(keys[13], /served otherwise/), 'a game served without --compile is caught'); game(keys[13]);
game(keys[14], { run: './' + readJournal(`${dir}/paired-${label}.jsonl`).find((e) => e.key === keys[14]).run, reuse: true });
ok(caught(keys[14], /not a run folder/), "sol: a run reused as './<run>' is caught"); game(keys[14]);
game(keys[9], { fields: { fighter: 'Davis', vs: 'Deep' }, character: 'Davis' });
ok(caught(keys[9], /fields differ from its key/), 'B5: an entry whose fields are another fixture is caught'); game(keys[9]);
const reused = readJournal(`${dir}/paired-${label}.jsonl`).find((e) => e.key === keys[7]).run;
game(keys[47], { run: reused, reuse: true });
ok(check().problems.some((p) => p.key === keys[47] && /also in journal line/.test(p.why)), 'a run claimed by two games is caught');
r = report('--notes-reviewed', digest);
ok(r.status === 1 && /fail their manifest check/.test(r.stderr), 'a report with caught entries is not valid');
const before = JSON.parse(report().stdout).notes.length;
game(keys[20], { note: 'stood in the fire' }); game(keys[20]);
ok(JSON.parse(report().stdout).notes.some((n) => n.note?.note === 'stood in the fire') && JSON.parse(report().stdout).notes.length === before + 1,
  "sol: a superseded game's note is still listed");

console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
