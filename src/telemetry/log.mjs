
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
  const startFile = join(runDir, 'started.json');
  writeFileSync(startFile, JSON.stringify({ id, startedAt: new Date(started).toISOString(), ...meta }, null, 2));
  let base = null, baseId = null;
  const counts = { ticks: 0, judgements: 0, answers: 0, misses: 0, notes: 0 };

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

    tick(row) {
      counts.ticks++;
      write('ticks', { t: Date.now() - started, ...row });
    },

    judgement({ tick, schema, questions, criteria, withheld, gates, state, answers, latencyMs, evalMs, usage, requestId, model, source, action, miss, superseded, arena, error }) {
      counts.judgements++;
      if (answers) counts.answers++; else counts.misses++;
      write('judgements', {
        t: Date.now() - started, tick, schema, questions, criteria, withheld, gates, state, answers,
        latencyMs, evalMs, usage, requestId, model, source, action, miss, superseded, arena,
        error: error ? String(error.message ?? error) : undefined,
      });
    },

    note({ tick, text }) {
      counts.notes++;
      write('notes', { t: Date.now() - started, tick, text });
    },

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

export function askedQuestions(schema, row) {
  if (!row.questions) return schema;
  return Object.fromEntries(Object.entries(row.questions).map(([qid, own]) => [qid, { ...schema[qid], ...own }]));
}

const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
