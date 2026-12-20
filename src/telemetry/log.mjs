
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
  const pending = new Map(), dispositions = new Map(), written = new Set();
  function flushJudgement(tick, force = false) {
    const row = pending.get(tick);
    if (!row) return;
    const history = dispositions.get(tick) ?? [];
    const last = history.at(-1);
    if (!force && (!last || last.status === 'deferred')) return;
    write('judgements', { ...row, disposition: last?.status ?? null, dispositionTick: last?.tick ?? null,
      ...(last?.why && { dispositionReason: last.why }), dispositions: history });
    pending.delete(tick);
    dispositions.delete(tick);
    written.add(tick);
  }
  function flushReady(force = false) {
    for (const tick of pending.keys()) {
      flushJudgement(tick, force);
      if (pending.has(tick)) break;
    }
  }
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

    judgement({ tick, schema, questions, criteria, withheld, gates, menuAsk, state, answers, latencyMs, timing, usage, requestId, model, source, action, miss, superseded, arena, error, arrivalTick, arrivedAtMs, observation, menuWindow, askSuppressed }) {
      counts.judgements++;
      if (answers) counts.answers++; else counts.misses++;
      const row = {
        t: Date.now() - started, tick, schema, questions, criteria, withheld, gates, menuAsk, state, answers,
        latencyMs, timing, usage, requestId, model, source, action, miss, superseded, arena,
        arrivalTick, arrivedAtMs, observation, menuWindow, askSuppressed,
        error: error ? String(error.message ?? error) : undefined,
      };
      if (arrivalTick == null) write('judgements', row);
      else { pending.set(tick, row); flushReady(); }
    },

    disposition(event) {
      if (written.has(event.askedAt)) return;
      const history = dispositions.get(event.askedAt) ?? [];
      history.push(event);
      dispositions.set(event.askedAt, history);
      flushReady();
    },

    note({ tick, text }) {
      counts.notes++;
      write('notes', { t: Date.now() - started, tick, text });
    },

    async close(extra = {}) {
      flushReady(true);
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

const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
