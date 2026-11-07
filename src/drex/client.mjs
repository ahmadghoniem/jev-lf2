/**
 * Client for the local student, scoped to a real-time control loop.
 *
 * The student runs on this machine (../local-model-bench/scripts/vela_server.py, 127.0.0.1:8090) and takes Drex's
 * wire format, `{ model, state, questions }` to `/v1/systemone` (docs/drex-api.md), with no key and no request
 * budget. `STUDENT_URL` points elsewhere. The hosted providers (Drex, Baseten, Fastino, elephant-1 on Colab) left
 * this branch on 2026-11-07 (the user: "remove anything that supports hosted model and not our local model"); main's
 * client keeps them, and Drex Max, the teacher, is asked from there.
 *
 * A live call gets one attempt and a hard deadline: an answer that lands 500 ms late is a decision about a fight that
 * has already moved on, and a miss degrades to the executor's reflexes. Retries exist only in `replay()`, which runs
 * offline against recorded states where latency does not matter.
 */

const DEFAULTS = {
  baseURL: 'http://127.0.0.1:8090',
  model: 'vela3-student',
  /**
   * Per-call ceiling. Beyond this the answer is worthless to a live fight. The local student's slowest of 5,971
   * answers took 427 ms and 9 took over 300 (2026-11-07); 1400 was set for hosted models.
   */
  deadlineMs: 300,
};

// ---------------------------------------------------------------- errors

class DrexError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = new.target.name;
  }
}

const isRecord = (v) => typeof v === 'object' && v !== null;

/** The message in an error body: the server answers `{"error": "..."}`. */
function extractMessage(body) {
  if (typeof body === 'string') return body || undefined;
  if (!isRecord(body)) return undefined;
  const { error, message } = body;
  if (typeof error === 'string') return error;
  if (isRecord(error) && typeof error.message === 'string') return error.message;
  if (typeof message === 'string') return message;
  return undefined;
}

class APIError extends DrexError {
  constructor(status, body) {
    const detail = extractMessage(body);
    const raw = body === undefined ? '(no body)' : typeof body === 'string' ? body : JSON.stringify(body);
    super(`${status} ${detail ?? (raw.length > 200 ? `${raw.slice(0, 200)}…` : raw)}`);
    this.status = status;
    this.body = body;
  }

  /** Whether the same request is worth sending again, offline: the server failed, not the request. */
  get retryable() {
    return this.status === 408 || this.status >= 500;
  }
}

/** A call that ran past its deadline. Expected during play, not an outage. */
class DeadlineExceeded extends DrexError {
  constructor(ms) {
    super(`no answer within ${ms}ms`);
    this.deadlineMs = ms;
  }
}

// ---------------------------------------------------------------- client

export function createClient({
  baseURL = process.env.STUDENT_URL ?? DEFAULTS.baseURL,
  model = DEFAULTS.model,
  deadlineMs = DEFAULTS.deadlineMs,
  fetchImpl = globalThis.fetch,
} = {}) {
  const url = `${baseURL.replace(/\/+$/, '')}/v1/systemone`;
  const headers = { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'jev-harness/0.1' };

  /** Running totals, read by the telemetry writer at the end of a run; `models` counts which model answered. */
  const usage = { calls: 0, misses: 0, errors: 0, models: {} };

  async function post(body, ms, signal) {
    const timeout = AbortSignal.timeout(ms);
    const abort = signal ? AbortSignal.any([timeout, signal]) : timeout;
    const started = performance.now();

    let res;
    try {
      res = await fetchImpl(url, { method: 'POST', headers, body: JSON.stringify(body), signal: abort, keepalive: true });
    } catch (err) {
      if (timeout.aborted) throw new DeadlineExceeded(ms);
      throw err;
    }

    const text = await res.text();
    const raw = text.length === 0 ? undefined : safeJson(text);
    if (!res.ok) throw new APIError(res.status, raw);

    usage.calls++;
    if (raw?.model) usage.models[raw.model] = (usage.models[raw.model] ?? 0) + 1;
    return { ...raw, latencyMs: Math.round(performance.now() - started) };
  }

  return {
    usage,
    /** Which model answers. Shown on the overlay. */
    model,

    /**
     * Opens the connection before the fight needs it, so the first decision of a run is not the slow one.
     * One tiny question costs a few dozen tokens.
     */
    async warm() {
      const t0 = performance.now();
      await this.ask({ state: 'Connection check before a match.', deadlineMs: 5000,
        questions: { ready: { type: 'noul', instructions: 'Is this a connection check?',
          criteria: { true: 'Yes.', false: 'No.' } } } });
      return Math.round(performance.now() - t0);
    },

    /**
     * One judgement, one attempt, one deadline. Returns `null` instead of throwing when the answer did not arrive in
     * time or the server failed, because the caller's only sane response to either is to keep playing. A malformed
     * request still throws and stops the game. `onMiss` gets why a null came back (the deadline, the server's status,
     * or a network failure), so the run log can tell a slow answer from a server that is down.
     */
    async ask({ state, questions, deadlineMs: ms = deadlineMs, signal, onMiss } = {}) {
      validateQuestions(questions);
      try {
        return await post({ model, state, questions }, ms, signal);
      } catch (err) {
        if (err instanceof DeadlineExceeded) { usage.misses++; onMiss?.({ kind: 'deadline', deadlineMs: ms }); return null; }
        if (err instanceof APIError && err.retryable) {
          usage.errors++;
          onMiss?.({ kind: 'status', status: err.status, message: String(err.message).slice(0, 200) });
          return null;
        }
        if (err?.name === 'AbortError') { onMiss?.({ kind: 'aborted' }); return null; }
        if (err instanceof APIError) throw err;
        usage.errors++;
        onMiss?.({ kind: 'network', message: String(err?.cause?.code ?? err?.message ?? err).slice(0, 200) });
        return null;
      }
    },

    /**
     * The offline path: recorded states replayed against a revised question schema. Nothing is waiting on the
     * answer, so this is where retries belong.
     */
    async replay({ state, questions, maxRetries = 3, deadlineMs: ms = 30000 } = {}) {
      validateQuestions(questions);
      for (let attempt = 0; ; attempt++) {
        try {
          return await post({ model, state, questions }, ms);
        } catch (err) {
          const retryable = err instanceof DeadlineExceeded || (err instanceof APIError && err.retryable);
          if (!retryable || attempt >= maxRetries) throw err;
          await sleep(Math.min(500 * 2 ** attempt, 5000));
        }
      }
    },
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const safeJson = (text) => { try { return JSON.parse(text); } catch { return text; } };

function validateQuestions(questions) {
  if (!questions || Object.keys(questions).length === 0) throw new DrexError('at least one question is required');
}
