/**
 * Waits until Drex replies fast enough to play a game that measures the code.
 * Exits 0 when the median of PROBE_ASKS replayed real asks is at most
 * `--max-reply-ms`, checking once a minute; exits 1 after `--wait-min`
 * minutes. Run by hand; series.mjs ran it before each game until 2026-10-13.
 *
 *   node scripts/wait-for-drex.mjs --max-reply-ms 450 --wait-min 20
 *
 * Each probe first waits for the shared request budget (client.mjs), so a
 * probe right after a game is not refused by the rate limit and read as slow.
 *
 * A game played while the model is slow measures the service: on 2026-09-29 the
 * median reply went from 301 ms to 553-558 ms within two hours, and of 20
 * games the 10 with the slowest replies dealt 236 per 1000 ticks against 308.
 * The probe replays the latest recorded ask's state and action options (about
 * 1400 input tokens, against about 2200 for a real ask with its follow-ups);
 * it still read close to the real asks: 338 and 376 ms before two games whose
 * asks took a median 375 and 363. 450 lies between normal (290-380) and the
 * slow spell (550 and up); at 400 it held a game for minutes at 409-413.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { arg, loadApiKey } from '../src/cli.mjs';
import { createClient } from '../src/drex/client.mjs';

const maxReplyMs = Number(arg('max-reply-ms', 450));
const waitMin = Number(arg('wait-min', 20));
const PROBE_ASKS = 5;
const DEADLINE_MS = 1400;  // play.mjs's; a miss counts as this

loadApiKey();
const client = createClient();

/** The most recent recorded ask with its state and options. */
function recordedAsk() {
  for (const d of readdirSync('runs').filter((x) => /^\d{4}-/.test(x)).sort().reverse()) {
    if (!existsSync(`runs/${d}/judgements.jsonl`)) continue;
    for (const l of readFileSync(`runs/${d}/judgements.jsonl`, 'utf8').trim().split('\n').reverse()) {
      try { const j = JSON.parse(l); if (j.state && j.criteria?.action && j.model) return j; } catch { /* partial line */ }
    }
  }
  return null;
}

async function replyMs(row) {
  const questions = { action: { type: 'choice',
    instructions: 'Choose what to do next in this fight. Every option listed is available right now.',
    criteria: row.criteria.action } };
  const took = [];
  for (let i = 0; i < PROBE_ASKS; i++) {
    await client.whenReady();
    const t0 = Date.now();
    const a = await client.ask({ state: row.state, questions, deadlineMs: DEADLINE_MS });
    took.push(a ? Date.now() - t0 : DEADLINE_MS);
  }
  return took.sort((a, b) => a - b)[PROBE_ASKS >> 1];
}

const row = recordedAsk();
if (!row) { console.log('no recorded ask to probe with; not waiting'); process.exit(0); }
const until = Date.now() + waitMin * 60000;
for (;;) {
  const ms = await replyMs(row);
  if (ms <= maxReplyMs) { console.log(`Drex replies in ${ms} ms (median of ${PROBE_ASKS})`); process.exit(0); }
  if (Date.now() > until) { console.error(`Drex still replies in ${ms} ms after ${waitMin} min`); process.exit(1); }
  console.log(`Drex replies in ${ms} ms, over ${maxReplyMs}; checking again in a minute`);
  await new Promise((r) => setTimeout(r, 60000));
}
