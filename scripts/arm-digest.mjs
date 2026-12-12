// Per-arm game digest for a paired series (owner 12-12: "i'd want analysis on each model ... you can setup tools
// and have weaveros models use them for their analysis"). Reads the series journal and, for every valid game,
// combines the existing analyses with the student's own picks:
// - report-run.mjs analyzeRun: survival, HP lost (while defending or not), HP dealt, action mix, latency;
// - src/telemetry/summary.mjs: asks, answer time, model time, specials started, average MP at a start;
// - judgements.jsonl: every answered pick, grouped (wait, defend, escape, stay_down/flip, approach, attack,
//   special, other) and three problem counts: an attack picked on an invisible foe (every hit passes through
//   him, LEDGER "Get-up blink"), a special picked short of its MP cost, and the share of picks under 0.3 confidence.
// Writes runs/digest-<label>.json (per game) and runs/digest-<label>.md (per arm and per fixture).
// Usage: node scripts/arm-digest.mjs --label <series label>
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { arg } from '../src/cli.mjs';
import { readJournal, validGames } from '../src/paired.mjs';
import { analyzeRun } from './report-run.mjs';
import { summarizeRunDir } from '../src/telemetry/summary.mjs';
import { isAttackOption } from '../src/executor/actions.mjs';

const label = arg('label', 'paired');
const runsDir = arg('runs', 'runs');
const specFile = `${runsDir}/paired-${label}.series.json`;
if (!existsSync(specFile)) { console.error(`${specFile} missing`); process.exit(1); }
const spec = JSON.parse(readFileSync(specFile, 'utf8'));
const { good } = validGames(readJournal(`${runsDir}/paired-${label}.jsonl`), spec, runsDir);

const GROUPS = {
  wait: (a) => a === 'wait',
  defend: (a) => a === 'defend',
  escape: (a) => ['run_out', 'roll_away', 'jump_back', 'jump_over', 'retreat', 'walk_away'].includes(a),
  stay_or_flip: (a) => ['stay_down', 'flip_up', 'flip_back', 'flip_forward'].includes(a),
  approach: (a) => ['close_in', 'close_distance', 'run_in', 'walk_in'].includes(a),
  special: (a) => a.startsWith('special_'),
  attack: (a) => isAttackOption(a) && !a.startsWith('special_'),
};
const groupOf = (a) => Object.entries(GROUPS).find(([, f]) => f(a))?.[0] ?? 'other';

function picks(runDir) {
  const out = { n: 0, groups: {}, top: {}, invisibleFoeAttacks: 0, invisibleFoeAsks: 0, unpaidSpecials: 0, lowConfidence: 0 };
  const path = `${runDir}/judgements.jsonl`;
  if (!existsSync(path)) return out;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (!line) continue;
    let r; try { r = JSON.parse(line); } catch { continue; }
    const choice = r.answers?.action?.choice;
    if (!choice || r.source !== 'student') continue;
    out.n++;
    const g = groupOf(choice);
    out.groups[g] = (out.groups[g] ?? 0) + 1;
    out.top[choice] = (out.top[choice] ?? 0) + 1;
    if ((r.answers.action.confidence ?? 1) < 0.3) out.lowConfidence++;
    const foe = r.arena?.threats?.[0];
    if (foe && Number.isFinite(foe.blink) && foe.blink < 0) {
      out.invisibleFoeAsks++;
      if (isAttackOption(choice)) out.invisibleFoeAttacks++;
    }
    const cost = Number(/MP cost (\d+)/.exec(String(r.criteria?.action?.[choice] ?? ''))?.[1] ?? 0);
    if (cost > 0 && Number.isFinite(r.arena?.me?.mp) && r.arena.me.mp < cost) out.unpaidSpecials++;
  }
  out.top = Object.fromEntries(Object.entries(out.top).sort((a, b) => b[1] - a[1]).slice(0, 8));
  return out;
}

const games = [];
for (const [key, r] of good) {
  const [rep, fixture, vs, arm] = key.split('|');
  const dir = `${runsDir}/${r.run}`;
  let a = null; try { a = analyzeRun(dir); } catch (e) { a = { error: String(e) }; }
  let tel = null; try { tel = summarizeRunDir(dir); } catch (e) { tel = { error: String(e) }; }
  games.push({
    key, arm, rep: Number(rep), fixture, vs, run: r.run,
    endHp: a?.survival?.endingHp ?? null, deathSec: a?.survival?.deathSec ?? null, livePct: a?.survival?.livePct ?? null,
    hpLost: a?.damageTaken?.total ?? null, hpLostDefending: a?.damageTaken?.defending ?? null,
    hpDealt: a?.damageDealt?.total ?? null, sources: a?.actionMix?.sources ?? null,
    latencyP50: a?.latency?.p50 ?? null, latencyP95: a?.latency?.p95 ?? null,
    telemetry: tel, picks: picks(dir),
  });
}
writeFileSync(`${runsDir}/digest-${label}.json`, JSON.stringify({ label, spec: { arms: spec.arms, reps: spec.reps }, games }, null, 1));

const sum = (xs) => xs.reduce((s, x) => s + (Number.isFinite(x) ? x : 0), 0);
const mean = (xs) => { const v = xs.filter(Number.isFinite); return v.length ? sum(v) / v.length : null; };
const f1 = (x) => (x == null ? '-' : Math.round(x * 10) / 10);
const pct = (x, n) => (n ? `${Math.round((1000 * x) / n) / 10}%` : '-');
let md = `# Digest: ${label}\n\n${games.length} valid games. Picks are the student's answered asks (reflex and idle ticks excluded).\n`;
for (const arm of spec.arms.map((x) => x.name)) {
  const g = games.filter((x) => x.arm === arm);
  if (!g.length) continue;
  const n = sum(g.map((x) => x.picks.n));
  const grp = {}; for (const x of g) for (const [k, v] of Object.entries(x.picks.groups)) grp[k] = (grp[k] ?? 0) + v;
  const top = {}; for (const x of g) for (const [k, v] of Object.entries(x.picks.top)) top[k] = (top[k] ?? 0) + v;
  md += `\n## ${arm} (${spec.arms.find((x) => x.name === arm)?.model}), ${g.length} games\n\n`;
  md += `| measure | value |\n|---|---|\n`;
  md += `| mean HP dealt / lost per game | ${f1(mean(g.map((x) => x.hpDealt)))} / ${f1(mean(g.map((x) => x.hpLost)))} |\n`;
  md += `| net HP per game (dealt - lost) | ${f1(mean(g.map((x) => (x.hpDealt ?? 0) - (x.hpLost ?? 0))))} |\n`;
  md += `| games survived to the end | ${g.filter((x) => x.deathSec == null).length} of ${g.length} |\n`;
  md += `| HP lost while defending | ${pct(sum(g.map((x) => x.hpLostDefending)), sum(g.map((x) => x.hpLost)))} |\n`;
  md += `| answer time p50 / p95 (ms) | ${f1(mean(g.map((x) => x.latencyP50)))} / ${f1(mean(g.map((x) => x.latencyP95)))} |\n`;
  md += `| specials started per game | ${f1(mean(g.map((x) => x.telemetry?.specialsStarted)))} |\n`;
  md += `| average MP at a special start | ${f1(mean(g.map((x) => x.telemetry?.avgMpAtSpecialStart)))} |\n`;
  md += `| picks | ${n} |\n`;
  for (const k of [...Object.keys(GROUPS), 'other']) md += `| picks: ${k} | ${pct(grp[k] ?? 0, n)} |\n`;
  md += `| attacks picked on an invisible foe | ${sum(g.map((x) => x.picks.invisibleFoeAttacks))} of ${sum(g.map((x) => x.picks.invisibleFoeAsks))} asks |\n`;
  md += `| specials picked short of MP | ${sum(g.map((x) => x.picks.unpaidSpecials))} |\n`;
  md += `| picks under 0.3 confidence | ${pct(sum(g.map((x) => x.picks.lowConfidence)), n)} |\n`;
  md += `\nTop picks: ${Object.entries(top).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => `${k} ${v}`).join(', ')}\n`;
  md += `\n| fixture | games | mean net HP | mean HP dealt | mean HP lost | wait / defend / escape share |\n|---|---|---|---|---|---|\n`;
  for (const fx of [...new Set(g.map((x) => `${x.fixture} vs ${x.vs}`))]) {
    const h = g.filter((x) => `${x.fixture} vs ${x.vs}` === fx);
    const hn = sum(h.map((x) => x.picks.n));
    const share = (k) => pct(sum(h.map((x) => x.picks.groups[k] ?? 0)), hn);
    md += `| ${fx} | ${h.length} | ${f1(mean(h.map((x) => (x.hpDealt ?? 0) - (x.hpLost ?? 0))))} | ${f1(mean(h.map((x) => x.hpDealt)))} | ${f1(mean(h.map((x) => x.hpLost)))} | ${share('wait')} / ${share('defend')} / ${share('escape')} |\n`;
  }
}
writeFileSync(`${runsDir}/digest-${label}.md`, md);
console.log(`wrote ${runsDir}/digest-${label}.json and .md (${games.length} games)`);
