/**
 * Offline outcome scorer and rare-moment sampler over logged LF2 runs.
 *
 * Joins `judgements.jsonl` with 30 Hz `ticks.jsonl` across recorded games:
 *   1. Checks whether the chosen move actually took control (`source === 'drex'`)
 *      and pressed its keys within the next 15 ticks (rather than being immediately
 *      superseded or overridden by a reflex before any key went in).
 *   2. Scores each executed decision by the actual fight result over the next
 *      45 ticks (1.5 seconds):
 *        score = (enemy_hp_lost - my_hp_lost)
 *              + 15 * (enemy_guard_broken_or_dizzy)
 *              - 15 * (my_guard_broken_or_dizzy)
 *   3. Flags rare, decisive moments (John casting a force field, standing force
 *      field, incoming projectile clash, heavy guard-breaking swing, ground fire,
 *      enemy drinking, flute lift) and low-confidence asks (Laya-style uncertainty
 *      where the top two options are close in probability).
 *
 * Usage:
 *   node C:/LF2-Remastered/neon-plan/argon/score_outcomes.mjs [--prefix 2026-11-19]
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';

const RUNS = 'C:/LF2-Remastered/jev-harness/runs';
const prefix = process.argv.includes('--prefix') ? process.argv[process.argv.indexOf('--prefix') + 1] : '2026-11-19';
const HORIZON = 45; // 1.5 seconds at 30 ticks/s

const isAttack = (a) => a && (a.startsWith('special_') || ['dash_attack', 'run_attack', 'jump_attack', 'rush_attack', 'punch', 'shoot'].includes(a));

let totalAsks = 0, executedAsks = 0, supersededOrOverridden = 0;
let rareCounts = { forceFieldCast: 0, forceFieldStanding: 0, incomingBall: 0, drinking: 0, groundFire: 0, lowConfidence: 0 };
let scoreByAction = {};
let ffCastScores = { ballPick: { n: 0, sum: 0 }, nonBallPick: { n: 0, sum: 0 } };

for (const run of readdirSync(RUNS).filter((d) => d.startsWith(prefix)).sort()) {
  const jf = `${RUNS}/${run}/judgements.jsonl`, tf = `${RUNS}/${run}/ticks.jsonl`;
  if (!existsSync(jf) || !existsSync(tf)) continue;
  const ticks = new Map();
  for (const l of readFileSync(tf, 'utf8').split('\n')) {
    if (!l) continue;
    try {
      const t = JSON.parse(l);
      if (t?.me && t.tick != null) ticks.set(t.tick, t);
    } catch {}
  }

  for (const l of readFileSync(jf, 'utf8').split('\n')) {
    if (!l) continue;
    let j;
    try { j = JSON.parse(l); } catch { continue; }
    if (!j?.arena?.me || !j.action || j.tick == null) continue;
    totalAsks++;

    // Laya-style uncertainty check: top-1 minus top-2 probability < 0.15
    const probs = Object.values(j.answers?.action?.probabilities ?? {}).map(Number).sort((a, b) => b - a);
    if (probs.length >= 2 && probs[0] - probs[1] < 0.15) rareCounts.lowConfidence++;

    const t0 = j.arena.threats?.[0];
    const isJohnCast = t0?.name === 'John' && t0.frame >= 270 && t0.frame <= 277;
    const hasField = (j.arena.walls ?? []).some((w) => w.field);
    if (isJohnCast) rareCounts.forceFieldCast++;
    if (hasField) rareCounts.forceFieldStanding++;
    if ((j.arena.flying ?? []).some((i) => i.energy && i.hostile)) rareCounts.incomingBall++;
    if (t0?.doing === 'drinking') rareCounts.drinking++;
    if ((j.arena.energy ?? []).some((e) => e.name === 'firen_flame' && Math.abs((e.x ?? 0) - j.arena.me.x) <= 38)) rareCounts.groundFire++;

    // Check execution in ticks.jsonl over [j.tick, j.tick + 18]:
    // An attack counts as executed only if our fighter actually entered an attack/special animation frame
    // (60..95 or 235..310) while that decision held control (`source === 'drex'`).
    let ranTicks = 0, attackFired = !isAttack(j.action);
    for (let k = j.tick; k <= j.tick + 18; k++) {
      const tk = ticks.get(k);
      if (!tk) continue;
      if (tk.source === 'drex' && tk.action === j.action) {
        ranTicks++;
        const f = tk.me.frame;
        if ((f >= 60 && f <= 95) || (f >= 235 && f <= 310)) attackFired = true;
      }
    }
    if (ranTicks === 0 || !attackFired) {
      supersededOrOverridden++;
      continue;
    }
    executedAsks++;

    // Compute 45-tick (1.5 s) outcome score
    const startTick = ticks.get(j.tick);
    let endTick = null;
    for (let k = j.tick + HORIZON; k >= j.tick; k--) {
      if (ticks.has(k)) { endTick = ticks.get(k); break; }
    }
    if (!startTick || !endTick) continue;

    const myHpLost = Math.max(0, (startTick.me.hp ?? 0) - (endTick.me.hp ?? 0));
    const foe0 = startTick.threats?.[0];
    const foe1 = (endTick.threats ?? []).find((t) => t.slot === foe0?.slot) ?? endTick.threats?.[0];
    const foeHpLost = foe0 && foe1 ? Math.max(0, (foe0.hp ?? 0) - (foe1.hp ?? 0)) : 0;

    let myBrokenOrDizzy = 0, foeBrokenOrDizzy = 0;
    for (let k = j.tick + 1; k <= j.tick + HORIZON; k++) {
      const tk = ticks.get(k);
      if (!tk) continue;
      if (tk.me.doing === 'broken_guard' || tk.me.doing === 'dizzy') myBrokenOrDizzy = 1;
      const tf0 = tk.threats?.[0];
      if (tf0?.doing === 'broken_guard' || tf0?.doing === 'dizzy') foeBrokenOrDizzy = 1;
    }

    const score = (foeHpLost - myHpLost) + 15 * foeBrokenOrDizzy - 15 * myBrokenOrDizzy;
    const s = (scoreByAction[j.action] ??= { n: 0, sum: 0, foeHp: 0, myHp: 0 });
    s.n++; s.sum += score; s.foeHp += foeHpLost; s.myHp += myHpLost;

    const fieldOnLineInFront = isJohnCast || (j.arena.walls ?? []).some((w) => w.field && w.infront && Math.abs(w.dz ?? 0) <= 16 && w.gap < (t0?.gap ?? Infinity));
    if (fieldOnLineInFront) {
      const ball = j.action === 'shoot' || /ball|arrow|blastpush|biscuit|DA_action|blast/.test(j.action);
      const b = ball ? ffCastScores.ballPick : ffCastScores.nonBallPick;
      b.n++; b.sum += score;
    }
  }
}

console.log(JSON.stringify({
  prefix,
  totalAsks,
  executedAsks: `${executedAsks} (${((100 * executedAsks) / Math.max(1, totalAsks)).toFixed(1)}%)`,
  supersededOrOverridden: `${supersededOrOverridden} (${((100 * supersededOrOverridden) / Math.max(1, totalAsks)).toFixed(1)}%)`,
  rareCounts,
  forceFieldOutcomeScore: {
    ballPicks: { n: ffCastScores.ballPick.n, meanScore45Ticks: +(ffCastScores.ballPick.sum / Math.max(1, ffCastScores.ballPick.n)).toFixed(2) },
    nonBallPicks: { n: ffCastScores.nonBallPick.n, meanScore45Ticks: +(ffCastScores.nonBallPick.sum / Math.max(1, ffCastScores.nonBallPick.n)).toFixed(2) },
  },
  topActionsByCount: Object.fromEntries(
    Object.entries(scoreByAction)
      .sort((a, b) => b[1].n - a[1].n)
      .slice(0, 10)
      .map(([k, v]) => [k, { n: v.n, meanScore: +(v.sum / v.n).toFixed(2), meanDealt: +(v.foeHp / v.n).toFixed(1), meanTaken: +(v.myHp / v.n).toFixed(1) }])
  ),
}, null, 2));
