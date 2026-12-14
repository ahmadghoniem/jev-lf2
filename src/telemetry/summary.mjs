// Game telemetry (owner 12-10): per-game numbers that land in
// the run's manifest next to the loop summary —
// - the average MP the student had when a special it picked actually started. Read off the tick
//   rows, not the ask: a pick only counts once its entry frame plays after the keys went out
//   (attackEvents 'started'), and the MP is the previous tick row's me.mp (before the entry
//   frame takes its cost).
// - the average answer time per ask as the client measures it (the judgement row's latencyMs,
//   over answered asks) and the total model time for the game (their sum).
// - how many asks went out and how many specials started.
// The tracker runs live in the game loop and replays offline over saved runs (summarizeRunDir)
// with the same code.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function createGameTelemetry() {
  let asks = 0, answered = 0, latencySum = 0, specialsStarted = 0, mpSum = 0, mpReadings = 0;
  // 'started' events carry only the attempt id; the action is on the 'attempt' event with the same id.
  // The MP is read on the tick before the start, before the entry frame takes its cost.
  const actionById = new Map();
  let lastMp = null;
  return {
    observeJudgement(row) {
      asks++;
      if (row?.answers && typeof row?.latencyMs === 'number') {
        answered++;
        latencySum += row.latencyMs;
      }
    },
    observeTick(row) {
      for (const e of row?.attackEvents ?? []) {
        if (e?.event === 'attempt' && e.action) actionById.set(e.id, e.action);
        if (e?.event !== 'started' || !String(actionById.get(e.id) ?? '').startsWith('special_')) continue;
        specialsStarted++;
        if (typeof lastMp === 'number') { mpSum += lastMp; mpReadings++; }
      }
      if (typeof row?.me?.mp === 'number') lastMp = row.me.mp;
    },
    report() {
      return {
        asks,
        answered,
        avgLatencyMs: answered ? +((latencySum / answered).toFixed(1)) : null,
        totalModelMs: Math.round(latencySum),
        specialsStarted,
        avgMpAtSpecialStart: mpReadings ? +((mpSum / mpReadings).toFixed(1)) : null,
      };
    },
  };
}

const parseLines = (file) => {
  if (!existsSync(file)) return [];
  const rows = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { rows.push(JSON.parse(line)); } catch { /* a torn last line is not telemetry */ }
  }
  return rows;
};

export function summarizeRunDir(dir) {
  const telemetry = createGameTelemetry();
  for (const row of parseLines(join(dir, 'judgements.jsonl'))) telemetry.observeJudgement(row);
  for (const row of parseLines(join(dir, 'ticks.jsonl'))) telemetry.observeTick(row);
  return telemetry.report();
}
