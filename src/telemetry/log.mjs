/**
 * Run logging.
 *
 * The experiment is only as good as what gets written down, and the expensive
 * thing to lose is a judgement: a state that Jev saw, the answer it gave, and
 * what happened next. Those replay offline against a revised question schema.
 *
 * Two streams, because they run at different rates and get read for
 * different reasons:
 *
 *   ticks.jsonl        30 Hz   what the arena looked like — the raw record
 *   judgements.jsonl   ~2 Hz   what Jev was asked and answered
 *   notes.jsonl        rare    what the observer typed while the game was paused
 *
 * Outcomes — damage, deaths, what followed a decision — are derived from the
 * tick stream afterwards (scripts/breakdown.mjs, scripts/report-run.mjs).
 *
 * The question set is written once per run, as `schema-<id>.json`: the set of
 * the first ask. Each judgement row carries `questions`, the parts of its own
 * set that differ from that file (the situation note in the action
 * instructions, and the options of the action, follow-up and block-counter
 * questions change from ask to ask); `askedQuestions` lays them back over the
 * file. Hashing the whole set instead wrote a schema file for nearly every ask:
 * a benchmark over 2000 realistic ticks measured 1999 files and 6.94 MB that
 * way, against 1 file and 4.56 MB with the varying parts on the row.
 */

import { createWriteStream, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

export function openRun({ dir = 'runs', id = stamp(), meta = {} } = {}) {
  const runDir = join(dir, id);
  mkdirSync(runDir, { recursive: true });

  const streams = {
    ticks: createWriteStream(join(runDir, 'ticks.jsonl'), { flags: 'a' }),
    judgements: createWriteStream(join(runDir, 'judgements.jsonl'), { flags: 'a' }),
    notes: createWriteStream(join(runDir, 'notes.jsonl'), { flags: 'a' }),
  };
  const write = (stream, row) => streams[stream].write(`${JSON.stringify(row)}\n`);

  const started = Date.now();
  // What the run is, written before it starts and removed when manifest.json is
  // written, so a game stopped or crashed partway still names its arm, commit and
  // fighter. Scripts that need a finished run keep checking for manifest.json.
  const startFile = join(runDir, 'started.json');
  writeFileSync(startFile, JSON.stringify({ id, startedAt: new Date(started).toISOString(), ...meta }, null, 2));
  let base = null, baseId = null;
  const counts = { ticks: 0, judgements: 0, answers: 0, misses: 0, notes: 0 };

  /**
   * Returns the run's schema id and the parts of `questions` that differ from
   * the run's schema file, which the first call writes.
   */
  function useSchema(questions) {
    if (!base) {
      base = questions;
      baseId = createHash('sha256').update(JSON.stringify(base)).digest('hex').slice(0, 12);
      writeFileSync(join(runDir, `schema-${baseId}.json`), JSON.stringify(base, null, 2));
    }
    const own = Object.fromEntries(Object.entries(questions).map(([qid, q]) => [qid,
      Object.fromEntries(Object.entries(q).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(base[qid]?.[k])))]));
    return { schema: baseId, questions: own };
  }

  return {
    id,
    dir: runDir,
    useSchema,

    /** One row per executor tick. Keep it flat and small; this is the high-rate stream. */
    tick(row) {
      counts.ticks++;
      write('ticks', { t: Date.now() - started, ...row });
    },

    /**
     * One row per Jev call, including the calls that never came back — a miss
     * is data. `state` is stored verbatim because replay needs the exact input.
     */
    // `withheld` and `gates`: the options left off this decision and why (buildOptions in src/state/options.mjs).
    // `superseded`: its answer was dropped for a newer ask (CHANGE_DOINGS in loop.mjs); `arena`: what was asked about.
    judgement({ tick, schema, questions, criteria, withheld, gates, state, answers, latencyMs, evalMs, usage, requestId, model, source, action, miss, superseded, arena, error }) {
      counts.judgements++;
      if (answers) counts.answers++; else counts.misses++;
      write('judgements', {
        t: Date.now() - started, tick, schema, questions, criteria, withheld, gates, state, answers,
        latencyMs, evalMs, usage, requestId, model, source, action, miss, superseded, arena,
        error: error ? String(error.message ?? error) : undefined,
      });
    },

    /**
     * A note typed during a pause, pinned to the tick the pause began on, so
     * `scripts/notes.mjs` can show what was happening around it.
     */
    note({ tick, text }) {
      counts.notes++;
      write('notes', { t: Date.now() - started, tick, text });
    },

    /** Closes the streams and writes the manifest that describes the run. */
    async close(extra = {}) {
      const manifest = {
        id,
        startedAt: new Date(started).toISOString(),
        endedAt: new Date().toISOString(),
        durationMs: Date.now() - started,
        schemas: baseId ? [baseId] : [],
        counts,
        ...meta,
        ...extra,
      };
      writeFileSync(join(runDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
      rmSync(startFile, { force: true });
      await Promise.all(Object.values(streams).map((s) => new Promise((r) => s.end(r))));
      return manifest;
    },
  };
}

/**
 * The questions a judgement row was sent: its run's schema file with the row's
 * own parts laid over it. Rows before 2026-10-30 carry none; their schema file
 * is per ask, with the action options on the row as `criteria.action`.
 */
export function askedQuestions(schema, row) {
  if (!row.questions) return schema;
  return Object.fromEntries(Object.entries(row.questions).map(([qid, own]) => [qid, { ...schema[qid], ...own }]));
}

const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
