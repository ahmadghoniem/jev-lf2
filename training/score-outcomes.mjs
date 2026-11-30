/**
 * Step 2 prototype: Outcome scorer & smart rare/uncertain moment sampler.
 *
 * Reads logged games in jev-harness/runs/ (ticks.jsonl, judgements.jsonl, manifest.json)
 * and grades every decision that actually ran (ignoring ticks immediately overridden by
 * reflexes or replaced before any key was pressed).
 *
 * Score per executed decision =
 *   (enemy HP lost - our HP lost over the next 45 ticks / 1.5 s)
 *   + 15 if we broke the enemy's guard or made them dizzy in the next 30 ticks
 *   - 15 if our guard broke in the next 30 ticks
 *   + (won ? +25 : lost ? -25 : 0) discounted by time left in match
 *
 * Tags rare decisive moments (forming/active force field, heavy/worn guard, drinking,
 * incoming balls, holds, low-MP trade-offs) and measures model uncertainty (gap between
 * top-1 and top-2 probabilities) so training pulls rare & uncertain spots + a 5% random
 * spot check instead of swamping training with neutral walking ticks.
 *
 * Usage:
 *   node C:/LF2-Remastered/neon-plan/score-outcomes.mjs [--prefix neon-clean-1122] [--limit 50] [--out scored.jsonl]
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

const RUNS = 'C:/LF2-Remastered/jev-harness/runs';
const arg = (k, d = null) => {
  const i = process.argv.indexOf(`--${k}`);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : d;
};
const PREFIX = arg('prefix', null);
const LIMIT = Number(arg('limit', 100));
const OUT = arg('out', null);
const HORIZON = 45; // 1.5 s at 30 Hz

const JOHN_CAST = new Set([270, 273, 274, 275, 276, 277]);

function tagsOf(j) {
  const tags = [];
  const t0 = j.arena?.threats?.[0];
  const st = j.state || {};
  if (t0?.id === 2 && JOHN_CAST.has(t0.frame)) tags.push('force_field_forming');
  if ((st.danger || []).some((d) => d.what === 'force field' && d.status !== 'forming')) tags.push('force_field_active');
  if ((st.danger || []).some((d) => d.what && d.what !== 'force field' && !d.under_you)) tags.push('incoming_projectile');
  if ((st.danger || []).some((d) => d.under_you)) tags.push('ground_fire');
  if (t0?.doing === 'drinking') tags.push('drinking');
  if (t0?.doing === 'dizzy' || t0?.doing === 'broken_guard') tags.push('enemy_open');
  if (j.arena?.me?.holdPunches != null) tags.push('hold');
  if ((j.arena?.me?.guard ?? 0) >= 15) tags.push('guard_worn');
  if ((j.arena?.me?.mp ?? 500) < 150) tags.push('low_mp');
  return tags;
}

function uncertaintyOf(j) {
  const probs = Object.values(j.answers?.action?.probabilities || {}).sort((a, b) => b - a);
  if (probs.length < 2) return 0;
  return +(1 - (probs[0] - probs[1])).toFixed(3); // 1.0 = tied top-2, 0.0 = 100% certain
}

const dirs = readdirSync(RUNS).filter((d) => /^2026-/.test(d)).sort().reverse();
const scored = [];
const byTag = {};
let gamesRead = 0, totalJudgements = 0, executedJudgements = 0, skippedReflex = 0, skippedIdle = 0;

for (const d of dirs) {
  if (gamesRead >= LIMIT) break;
  const mfPath = `${RUNS}/${d}/manifest.json`;
  const tfPath = `${RUNS}/${d}/ticks.jsonl`;
  const jfPath = `${RUNS}/${d}/judgements.jsonl`;
  if (!existsSync(mfPath) || !existsSync(tfPath) || !existsSync(jfPath)) continue;
  let mf; try { mf = JSON.parse(readFileSync(mfPath, 'utf8')); } catch { continue; }
  if (PREFIX && !String(mf.label || '').startsWith(PREFIX)) continue;

  const ticks = new Map();
  let maxTick = 0;
  for (const l of readFileSync(tfPath, 'utf8').split('\n')) {
    if (!l) continue;
    try { const t = JSON.parse(l); if (t.tick != null) { ticks.set(t.tick, t); if (t.tick > maxTick) maxTick = t.tick; } } catch {}
  }
  if (!ticks.size) continue;
  gamesRead++;

  const outcome = mf.loop?.outcome;
  const terminal = outcome === 'won' ? 25 : outcome === 'lost' ? -25 : 0;

  for (const l of readFileSync(jfPath, 'utf8').split('\n')) {
    if (!l) continue;
    let j; try { j = JSON.parse(l); } catch { continue; }
    if (!j.action || j.tick == null || !j.arena?.me) continue;
    totalJudgements++;

    // Check if the chosen action actually ran in the next 10 ticks without being overridden by a reflex.
    let ran = false, hitReflex = false;
    for (let k = j.tick; k <= j.tick + 10; k++) {
      const tk = ticks.get(k);
      if (!tk) continue;
      if (tk.source === 'reflex') { hitReflex = true; break; }
      if (tk.action === j.action && (j.action === 'wait' || (tk.keys && tk.keys.length > 0))) { ran = true; break; }
    }
    if (!ran) { if (hitReflex) skippedReflex++; else skippedIdle++; continue; }
    executedJudgements++;

    const t0 = ticks.get(j.tick);
    const tEnd = ticks.get(Math.min(maxTick, j.tick + HORIZON)) || ticks.get(maxTick);
    if (!t0?.me || !tEnd?.me) continue;

    const myLost = Math.max(0, (t0.me.hp ?? 0) - (tEnd.me.hp ?? 0));
    const foeLost = Math.max(0, (t0.threats?.[0]?.hp ?? 0) - (tEnd.threats?.[0]?.hp ?? 0));
    let bonus = 0;
    for (let k = j.tick + 1; k <= Math.min(maxTick, j.tick + 30); k++) {
      const tk = ticks.get(k);
      if (!tk) continue;
      if (tk.threats?.[0]?.doing === 'broken_guard' || tk.threats?.[0]?.doing === 'dizzy') { bonus += 15; break; }
    }
    for (let k = j.tick + 1; k <= Math.min(maxTick, j.tick + 30); k++) {
      const tk = ticks.get(k);
      if (!tk) continue;
      if (tk.me?.doing === 'broken_guard') { bonus -= 15; break; }
    }
    const discount = Math.pow(0.995, Math.max(0, maxTick - j.tick));
    const score = +(foeLost - myLost + bonus + terminal * discount).toFixed(1);
    const tags = tagsOf(j);
    const unc = uncertaintyOf(j);
    for (const tg of tags) {
      const s = (byTag[tg] ??= { n: 0, scoreSum: 0, uncSum: 0 });
      s.n++; s.scoreSum += score; s.uncSum += unc;
    }
    if (OUT) {
      scored.push({
        id: `${d}/${j.tick}`, run: d, label: mf.label, fighter: mf.character, vs: mf.vs,
        action: j.action, score, foeLost, myLost, outcome, uncertainty: unc, tags,
      });
    }
  }
}

if (OUT) writeFileSync(OUT, scored.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
console.log(JSON.stringify({
  gamesRead, totalJudgements, executedJudgements,
  executedPct: totalJudgements ? +(100 * executedJudgements / totalJudgements).toFixed(1) : 0,
  skippedReflex, skippedIdle,
  rareTags: Object.fromEntries(Object.entries(byTag).map(([k, v]) => [
    k, { count: v.n, meanScore: +(v.scoreSum / v.n).toFixed(1), meanUncertainty: +(v.uncSum / v.n).toFixed(2) },
  ])),
}, null, 2));
