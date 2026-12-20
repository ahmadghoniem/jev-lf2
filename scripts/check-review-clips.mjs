import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openRun } from '../src/telemetry/log.mjs';
import { loadReview, auditReview, selectClips, framePlan } from '../src/capture/review-audit.mjs';

for (const [id, kind, lo, hi] of [
  ['2026-12-19T23-31-30', 'back_turned_threat', 1114, 1138],
  ['2026-12-19T23-34-23', 'idle_grab', 925, 954],
]) {
  const data = loadReview(`runs/${id}`);
  const audit = auditReview(data);
  assert(audit.moments.some((m) => m.kind === kind && m.lo <= hi && m.hi >= lo), `${id}: ${kind} flagged`);
  for (const all of [false, true]) {
    const clips = selectClips(data, audit, { all });
    assert(clips.some((c) => c.lo <= lo && c.hi >= hi), `${id}: ticks ${lo}-${hi} covered (all=${all})`);
    for (const c of clips) {
      const plan = framePlan(data, c);
      assert(plan.frames.length <= plan.before);
      const kept = new Set(plan.frames.map((f) => f.tick));
      for (const t of data.ticks) {
        if (!t.hits?.length && !t.drops?.length && !data.arrivals.has(t.tick)) continue;
        for (let k = Math.max(c.lo, t.tick - 4); k <= Math.min(c.hi, t.tick + 4); k++) {
          if (data.byTick.has(k)) assert(kept.has(k), `${id}: event at ${t.tick}, missing protected tick ${k}`);
        }
      }
    }
  }
  console.log(`${id}: ${kind} and ticks ${lo}-${hi} covered, critical frames preserved`);
}

const tmp = mkdtempSync(join(tmpdir(), 'review-menu-'));
try {
  const run = openRun({ dir: tmp, id: 'test' });
  run.judgement({ tick: 42, menuAsk: 'fall', action: 'flip_up' });
  await run.close();
  const row = JSON.parse(readFileSync(join(run.dir, 'judgements.jsonl'), 'utf8').trim());
  assert.equal(row.menuAsk, 'fall');
  console.log('menuAsk reaches judgements.jsonl');
} finally { rmSync(tmp, { recursive: true, force: true }); }
