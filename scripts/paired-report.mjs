/**
 * Judges a paired series (paired-series.mjs; council lf2-s10; lf2-s11 fixes, housekeeping-1202.md C2): per game, HP
 * dealt and taken (from the first and last ticks), net HP (dealt - taken), both per 1,000 ticks, and the result. Per
 * fixture and repetition, the first arm's net HP minus the second's; the mean difference with a 95% interval from a
 * bootstrap that resamples whole matchups (fighter v enemy, all their repetitions together). Wins and timeouts as counts
 * and percentages, per arm and fighter.
 *
 * Fails closed: the report is `valid` only when every game the pinned series needs (runs/paired-<label>.series.json:
 * reps x 20 fixtures x 2 arms) is in the journal and passes its manifest check (src/paired.mjs validGames), and the
 * games' notes have been read: the report lists every note and their digest, and --notes-reviewed <digest> must quote
 * it (muse B13). The spec itself is checked (src/paired.mjs checkSpec), and a valid report has exactly 40 pairs and 80
 * games. Otherwise it still writes the numbers, says why it is not valid, and exits 1.
 *
 *   node scripts/paired-report.mjs --label touchup [--notes-reviewed <digest>]
 */
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { arg } from '../src/cli.mjs';
import { readJournal, validGames, allKeys, checkSpec, notesDigest } from '../src/paired.mjs';

const label = arg('label', 'paired');
const runsDir = arg('runs', 'runs');
const parse = (l) => { try { return JSON.parse(l); } catch { return null; } };
const specFile = `${runsDir}/paired-${label}.series.json`;
if (!existsSync(specFile)) { console.error(`${specFile} missing: not a pinned series`); process.exit(1); }
const spec = JSON.parse(readFileSync(specFile, 'utf8'));
const [C, B] = spec.arms.map((a) => a.name);
const journal = readJournal(`${runsDir}/paired-${label}.jsonl`);
const { good, problems } = validGames(journal, spec, runsDir);
const rows = [...good.values()];
const missing = allKeys(spec).filter((k) => !good.has(k));

/**
 * HP dealt and taken. A dead fighter's last ticks carry no HP and no enemies (lf2-s10 round 3, Seat A: five losses
 * read as 500 dealt), so each side's end HP comes from the last tick that has it, and the side the outcome says died
 * ends at 0.
 */
function game(run) {
  const ticks = readFileSync(`${runsDir}/${run}/ticks.jsonl`, 'utf8').split('\n').filter(Boolean).map(parse).filter(Boolean);
  const first = ticks.find((t) => t.me?.hp != null && t.threats?.length);
  const foe0 = first?.threats?.[0];
  let meEnd = null, foeEnd = null;
  for (let i = ticks.length - 1; i >= 0 && (meEnd == null || foeEnd == null); i--) {
    const t = ticks[i];
    if (meEnd == null && t.me?.hp != null) meEnd = t.me.hp;
    const f = t.threats?.find((x) => x.slot === foe0?.slot);
    if (foeEnd == null && f?.hp != null) foeEnd = f.hp;
  }
  const m = existsSync(`${runsDir}/${run}/manifest.json`) ? JSON.parse(readFileSync(`${runsDir}/${run}/manifest.json`, 'utf8')) : {};
  const outcome = m.loop?.outcome ?? '?';
  if (outcome === 'lost') meEnd = 0;
  if (outcome === 'won') foeEnd = 0;
  const taken = (first?.me?.hp ?? 0) - (meEnd ?? 0), dealt = (foe0?.hp ?? 0) - (foeEnd ?? 0);
  const n = ticks.length;
  return { dealt, taken, net: dealt - taken, ticks: n, dealtPerK: (1000 * dealt) / n, takenPerK: (1000 * taken) / n, outcome };
}
const g = rows.map((r) => ({ ...r, ...game(r.run) }));
const by = new Map();
for (const r of g) { const k = `${r.rep}|${r.fighter}|${r.vs}`; const e = by.get(k) ?? {}; e[r.arm] = r; by.set(k, e); }
const pairs = [...by.entries()].filter(([, e]) => e[C] && e[B]).map(([k, e]) => ({ k, matchup: k.split('|').slice(1).join(' v '), d: e[C].net - e[B].net, dk: (1000 * e[C].net) / e[C].ticks - (1000 * e[B].net) / e[B].ticks }));
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);
let seed = 1; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const matchups = [...new Set(pairs.map((p) => p.matchup))];
const boot = (f) => {
  const out = [];
  for (let b = 0; b < 4000; b++) {
    const pick = matchups.map(() => matchups[Math.floor(rnd() * matchups.length)]);
    out.push(mean(pick.flatMap((m) => pairs.filter((p) => p.matchup === m).map(f))));
  }
  out.sort((a, b) => a - b);
  return [out[Math.floor(0.025 * out.length)], out[Math.floor(0.975 * out.length)]];
};
const arm = (name) => { const xs = g.filter((r) => r.arm === name); const c = (o) => xs.filter((r) => r.outcome === o).length;
  return { games: xs.length, won: c('won'), lost: c('lost'), other: xs.length - c('won') - c('lost'), winPct: +(100 * c('won') / Math.max(1, xs.length)).toFixed(1),
    dealtPerK: +mean(xs.map((r) => r.dealtPerK)).toFixed(1), takenPerK: +mean(xs.map((r) => r.takenPerK)).toFixed(1), netHp: +mean(xs.map((r) => r.net)).toFixed(1) }; };
const fighterNet = {};
for (const p of pairs) { const f = p.matchup.split(' v ')[0]; (fighterNet[f] ??= []).push(p.d); }
const failed = journal.filter((r) => r.key.endsWith('#failed')).length;
// Every game's notes: each journalled run, superseded or failed attempts included (sol's review, 12-02: a replayed
// game's earlier note dropped out of the list and its digest).
const everyRun = new Map();
for (const r of journal) for (const run of [r.run, ...(r.tried ?? [])]) if (run && !everyRun.has(run)) everyRun.set(run, { key: r.key, run });
const notes = [...everyRun.values()].flatMap((r) => {
  const f = `${runsDir}/${r.run}/notes.jsonl`;
  return existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => ({ key: r.key, run: r.run, note: parse(l) ?? l })) : [];
});
const unpaired = [...by.entries()].filter(([, e]) => !(e[C] && e[B])).map(([k]) => k);
const why = [
  ...(missing.length ? [`${missing.length} of ${allKeys(spec).length} games missing`] : []),
  ...(problems.length ? [`${problems.length} journal entries fail their manifest check`] : []),
  ...(unpaired.length ? [`${unpaired.length} fixtures unpaired`] : []),
  ...checkSpec(spec),
  ...(pairs.length !== 40 || g.length !== 80 ? [`${pairs.length} pairs and ${g.length} games, not 40 and 80`] : []),
  ...(arg('notes-reviewed') === notesDigest(notes) ? [] : [`notes not reviewed (${notes.length} notes listed, digest ${notesDigest(notes)}; read them, then pass --notes-reviewed ${notesDigest(notes)})`]),
];
const report = {
  label, valid: why.length === 0, why, challenger: C, control: B, spec,
  pairs: pairs.length, matchups: matchups.length, games: g.length, failedAttempts: failed, missing, problems, unpaired, notes,
  netHpDiff: { mean: +mean(pairs.map((p) => p.d)).toFixed(1), ci95: boot((p) => p.d).map((x) => +x.toFixed(1)) },
  netHpPerKDiff: { mean: +mean(pairs.map((p) => p.dk)).toFixed(1), ci95: boot((p) => p.dk).map((x) => +x.toFixed(1)) },
  arms: { [C]: arm(C), [B]: arm(B) },
  byFighter: Object.fromEntries(Object.entries(fighterNet).map(([f, ds]) => [f, { pairs: ds.length, meanNetHpDiff: +mean(ds).toFixed(1) }])),
};
writeFileSync(`${runsDir}/paired-${label}-report.json`, JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
if (why.length) { console.error(`NOT VALID: ${why.join('; ')}`); process.exit(1); }
