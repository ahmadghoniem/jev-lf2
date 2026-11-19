/**
 * Drex client, scoped to a real-time control loop.
 *
 * Derived from `@typesafe-ai/sdk` 0.6.0, whose wire format Drex keeps
 * (docs/drex-api.md). What is kept is the part that is tedious to get right
 * and identical everywhere: the error taxonomy, the way a 422 body is turned
 * into a readable message, `Retry-After` parsing, and the question builders.
 *
 * What is replaced is the retry policy. The SDK retries 408/429/5xx with
 * backoff, which is correct for a batch job and wrong inside a game tick: a
 * retry that lands 500 ms late is a decision about a fight that has already
 * moved on. Here a live call gets one attempt and a hard deadline, and a miss
 * degrades to the executor's reflexes. Retries exist only in `replay()`, which
 * runs offline against recorded states where latency does not matter.
 *
 * Every call, live or offline and from any script, goes through one request
 * budget per provider, shared on disk; see PROVIDERS.
 *
 * `DREX_API_KEY` is required; `DREX_MODEL` (default drex-max, pinned so a new
 * `drex-latest` cannot change a batch halfway) and `DREX_BASE_URL` are optional.
 * `DREX_PROVIDER=baseten` sends the same requests to Baseten's decision models
 * instead (see PROVIDERS), with `BASETEN_API_KEY`. `DREX_PROVIDER=colab` sends
 * them to elephant-1 served on a Colab GPU (docs/colab.md), with no key.
 * `DREX_PROVIDER=fastino` sends them to Fastino's Glide, with `FASTINO_API_KEY`.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const DEFAULTS = {
  /** Per-call ceiling. Beyond this the answer is worthless to a live fight. */
  deadlineMs: 1400,
};

/**
 * Where the decisions are asked. Baseten's decision models take Drex's request
 * format, `{ model, state, questions }` to `/v1/systemone`, and answer in the
 * same shape (checked 2026-10-22, mammoth-27b and elephant-9b). Each has its
 * own key and its own request budget, since the limits are per account.
 *
 * A budget is a bucket refilled at `perMinute` and holding at most `burst`, so
 * no 60 s holds more than perMinute + burst, while a few asks can still go
 * close together after a quiet spell. It is kept in a file outside the repo,
 * so back-to-back games, the reply probe before each one, and a second
 * worktree all draw on the same count, as the account does.
 * - Drex's free tier takes 120 requests a minute, counted over a sliding 60 s,
 *   and refuses the rest with a 429. Games asking every 350 ms sent 120-149 a
 *   minute: 0 of 444 asks missed with 115 or fewer sent in the previous 60 s,
 *   42 of 179 above that (the 5 Drex games of 2026-10-07). 110 + 6 = 116.
 * - Baseten's decision models take 600 a minute (the account page,
 *   2026-10-28; 500 on 2026-10-22). 540 + 10 = 550.
 * - Fastino's Glide answered 186 of 186 asks sent at 600 a minute for 20 s,
 *   no 429, median 407 ms, slowest tenth 693 ms (scratch/bench/burst.mjs,
 *   2026-11-02). 590 + 10 = 600, its limit.
 * - Colab is OneJev's own `qev serve` on one GPU, reached through an SSH port
 *   forward to localhost, so it has no key and no account limit; it answers
 *   one request at a time and the rest wait in turn.
 */
const PROVIDERS = {
  drex: { baseURL: 'https://drex.nace.ai', model: 'drex-max', keyVar: 'DREX_API_KEY',
    budget: { perMinute: 110, burst: 6, file: 'drex-budget.json' } },
  baseten: { baseURL: 'https://inference.baseten.co', model: 'decision-models/baseten-elephant-9b-latest',
    keyVar: 'BASETEN_API_KEY', budget: { perMinute: 540, burst: 10, file: 'baseten-budget.json' } },
  fastino: { baseURL: 'https://api.fastino.ai', model: 'fastino/glide', keyVar: 'FASTINO_API_KEY',
    budget: { perMinute: 590, burst: 10, file: 'fastino-budget.json' } },
  colab: { baseURL: 'http://localhost:8000', model: 'elephant-1', keyVar: null,
    budget: { perMinute: 6000, burst: 100, file: 'colab-budget.json' } },
  // The local student (../local-model-bench/scripts/vela_server.py), on this machine with no key and no account limit;
  // STUDENT_URL points elsewhere. It is asked its own copy of each ask (`audience`, studentCopy in student.mjs). Its
  // slowest of 5,971 answers took 427 ms and 9 took over 300 (run E, 2026-11-07), so its deadline is 300 against the
  // hosted 1400. Merged from the student's branch, exp/student-1105, 2026-11-19.
  local: { baseURL: process.env.STUDENT_URL ?? 'http://127.0.0.1:8090', model: 'vela3-student', keyVar: null,
    audience: 'student', deadlineMs: 300, budget: { perMinute: 60000, burst: 1000, file: 'local-budget.json' } },
};
const providerOf = (name) => {
  if (!PROVIDERS[name]) throw new DrexError(`unknown provider "${name}"; one of ${Object.keys(PROVIDERS).join(', ')}`);
  return PROVIDERS[name];
};

// ---------------------------------------------------------------- errors

class DrexError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = new.target.name;
  }
}

const isRecord = (v) => typeof v === 'object' && v !== null;

/** Pull a message out of a text, error, or FastAPI validation body. */
function extractMessage(body) {
  if (typeof body === 'string') return body || undefined;
  if (!isRecord(body)) return undefined;
  const { error, message, detail } = body;
  if (typeof error === 'string') return error;
  if (isRecord(error) && typeof error.message === 'string') return error.message;
  if (typeof message === 'string') return message;
  if (typeof detail === 'string') return detail;
  if (isRecord(detail) && typeof detail.message === 'string') return detail.message;
  if (Array.isArray(detail)) return describeValidationErrors(detail);
  return undefined;
}

/** `questions.action.criteria: field required; ...` — the useful half of a 422. */
function describeValidationErrors(errors) {
  const parts = errors.flatMap((e) => {
    if (!isRecord(e) || typeof e.msg !== 'string') return [];
    const loc = Array.isArray(e.loc) ? e.loc.filter((x) => x !== 'body').join('.') : '';
    return [loc ? `${loc}: ${e.msg}` : e.msg];
  });
  return parts.length > 0 ? parts.join('; ') : undefined;
}

class APIError extends DrexError {
  constructor(status, body, headers, message) {
    super(message ?? APIError.describe(status, body));
    this.status = status;
    this.body = body;
    this.headers = headers;
    this.requestId = (isRecord(body) && body.request_id) || headers?.get('x-request-id') || undefined;
  }

  static describe(status, body) {
    const detail = extractMessage(body);
    if (detail) return `${status} ${detail}`;
    if (body === undefined) return `${status} status code (no body)`;
    const raw = typeof body === 'string' ? body : JSON.stringify(body);
    return `${status} ${raw.length > 200 ? `${raw.slice(0, 200)}…` : raw}`;
  }

  static fromResponse(status, body, headers) {
    if (status === 401) return new AuthenticationError(status, body, headers);
    if (status === 402) return new CreditError(status, body, headers);
    if (status === 422) return new UnprocessableEntityError(status, body, headers);
    if (status === 429) return new RateLimitError(status, body, headers);
    if (status >= 500) return new ServerError(status, body, headers);
    return new APIError(status, body, headers);
  }

  /** Whether the same request is worth sending again, offline. */
  get retryable() {
    return this.status === 408 || this.status === 429 || this.status >= 500;
  }
}

class AuthenticationError extends APIError {}
/** Out of credit or no payment method: nothing more will be answered until the account is topped up. */
class CreditError extends APIError {
  constructor(status, body, headers) {
    super(status, body, headers, `${APIError.describe(status, body)} — the provider (DREX_PROVIDER, default drex) will not answer until its account has credit`);
  }
}
class UnprocessableEntityError extends APIError {}
class ServerError extends APIError {}
class RateLimitError extends APIError {
  get retryAfterMs() { return parseRetryAfter(this.headers); }
}

/** A call that ran past its deadline. Expected during play, not an outage. */
class DeadlineExceeded extends DrexError {
  constructor(ms) {
    super(`no answer within ${ms}ms`);
    this.deadlineMs = ms;
  }
}

/** Prefers `retry-after-ms`, falls back to `Retry-After` in seconds or a date. */
function parseRetryAfter(headers, now = Date.now()) {
  if (!headers) return undefined;
  const ms = Number(headers.get('retry-after-ms'));
  if (headers.has('retry-after-ms') && Number.isFinite(ms) && ms >= 0) return ms;
  const raw = headers.get('retry-after');
  if (raw === null || raw === undefined) return undefined;
  const seconds = Number(raw);
  if (Number.isFinite(seconds)) return seconds >= 0 ? seconds * 1000 : undefined;
  const date = Date.parse(raw);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

// ---------------------------------------------------------------- budget

/**
 * The shared request budget. `take()` spends one request if the bucket has
 * one and no 429 asked us to wait; `readyInMs()` says how long until it will.
 */
function createBudget({ perMinute, burst, file }, now = Date.now) {
  const load = () => {
    try {
      const s = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
      if (s && Number.isFinite(s.tokens) && Number.isFinite(s.at)) return s;
    } catch { /* torn or foreign file: start full */ }
    return { tokens: burst, at: now(), blockedUntil: 0 };
  };
  const refill = (s) => {
    const t = now();
    return { tokens: Math.min(burst, s.tokens + (Math.max(0, t - s.at) * perMinute) / 60000), at: t,
      blockedUntil: s.blockedUntil ?? 0 };
  };
  const save = (s) => { try { writeFileSync(file, JSON.stringify(s)); } catch { /* the count in memory still holds */ } };
  let state = load();

  return {
    // From the file, as take() reads it: another script spending the budget
    // would otherwise leave this saying yes and the ask coming back a miss.
    readyInMs() {
      state = refill(load());
      const short = state.tokens >= 1 ? 0 : Math.ceil(((1 - state.tokens) * 60000) / perMinute);
      return Math.max(short, state.blockedUntil - state.at);
    },
    take() {
      state = refill(load());
      if (state.tokens < 1 || state.at < state.blockedUntil) return false;
      state.tokens -= 1;
      save(state);
      return true;
    },
    /** A 429's `retry-after-ms`: no request goes out until it has passed. */
    block(ms) {
      state = refill(load());
      state.blockedUntil = Math.max(state.blockedUntil, state.at + ms);
      save(state);
    },
  };
}

// ---------------------------------------------------------------- client

export function createClient({
  provider = process.env.DREX_PROVIDER ?? 'drex',
  apiKey = process.env[providerOf(provider).keyVar],
  baseURL = process.env.DREX_BASE_URL ?? providerOf(provider).baseURL,
  model = process.env.DREX_MODEL ?? providerOf(provider).model,
  deadlineMs = providerOf(provider).deadlineMs ?? DEFAULTS.deadlineMs,
  fetchImpl = globalThis.fetch,
  // DREX_BUDGET_FILE: a second account's key keeps its own count (the user's second Drex key, 2026-11-12).
  budget = createBudget({ ...providerOf(provider).budget, file: process.env.DREX_BUDGET_FILE ?? join(tmpdir(), providerOf(provider).budget.file) }),
} = {}) {
  if (!apiKey && providerOf(provider).keyVar) throw new DrexError(`no API key; set ${providerOf(provider).keyVar} or pass apiKey`);

  const url = `${baseURL.replace(/\/+$/, '')}/v1/systemone`;
  const headers = {
    ...(apiKey && { Authorization: `Bearer ${apiKey}` }),
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'User-Agent': 'jev-harness/0.1 (from typesafe-sdk/0.6.0)',
  };

  /** Running totals, read by the telemetry writer at the end of a run. */
  // `models` counts which model answered; `budgetWaits` the asks the budget held back.
  const usage = { calls: 0, misses: 0, errors: 0, budgetWaits: 0, models: {} };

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
    if (!res.ok) {
      const err = APIError.fromResponse(res.status, raw, res.headers);
      if (err instanceof RateLimitError) budget.block(err.retryAfterMs ?? 1000);
      throw err;
    }

    usage.calls++;
    if (raw?.model) usage.models[raw.model] = (usage.models[raw.model] ?? 0) + 1;
    return { ...raw, latencyMs: Math.round(performance.now() - started),
      requestId: raw?.request_id ?? res.headers.get('x-request-id') ?? undefined };
  }

  /** Waits until the budget lets one request go, then spends it. */
  async function spend() {
    while (!budget.take()) await sleep(Math.max(50, budget.readyInMs()));
  }

  /** Waits until the budget would let one request go, without spending it. */
  async function whenReady() {
    for (let ms; (ms = budget.readyInMs()) > 0;) await sleep(ms);
  }

  return {
    usage,
    /** Which model answers. Shown on the overlay. */
    model,
    provider,
    /** Whose copy of the ask it reads: the teacher's, or the local student's (`studentCopy`). */
    audience: providerOf(provider).audience ?? 'teacher',

    /** Milliseconds until the budget lets the next request go; the loop asks only at 0. */
    readyInMs: () => budget.readyInMs(),
    whenReady,

    /**
     * Opens the connection before the fight needs it. The first call of a run
     * took 700-900 ms against ~300 once warm, and it used to be the first
     * decision, so the fighter stood idle for most of a second at the start.
     * One tiny question costs a few dozen tokens.
     */
    async warm() {
      await this.whenReady();
      const t0 = performance.now();
      await this.ask({ state: 'Connection check before a match.', deadlineMs: 5000,
        questions: { ready: { type: 'noul', instructions: 'Is this a connection check?',
          criteria: { true: 'Yes.', false: 'No.' } } } });
      return Math.round(performance.now() - t0);
    },

    /**
     * One judgement, one attempt, one deadline. Returns `null` instead of
     * throwing when the answer did not arrive in time or the service failed,
     * because the caller's only sane response to either is to keep playing.
     * Anything wrong with the *request* or the account still throws — a 401,
     * a 402 or a malformed question set stops the game. `onMiss` gets why a
     * null came back (the budget, the deadline, the service's status and
     * error type, or a network failure), so the run log can tell a slow
     * answer from a rate limit.
     */
    async ask({ state, questions, deadlineMs: ms = deadlineMs, signal, onMiss } = {}) {
      validateQuestions(questions);
      if (!budget.take()) {
        usage.budgetWaits++;
        onMiss?.({ kind: 'budget', readyInMs: budget.readyInMs() });
        return null;
      }
      try {
        return await post({ model, state, questions }, ms, signal);
      } catch (err) {
        if (err instanceof DeadlineExceeded) { usage.misses++; onMiss?.({ kind: 'deadline', deadlineMs: ms }); return null; }
        if (err instanceof APIError && err.retryable) { usage.errors++; onMiss?.(describeMiss(err)); return null; }
        if (err?.name === 'AbortError') { onMiss?.({ kind: 'aborted' }); return null; }
        if (err instanceof APIError) throw err;
        usage.errors++;
        onMiss?.({ kind: 'network', message: String(err?.cause?.code ?? err?.message ?? err).slice(0, 200) });
        return null;
      }
    },

    /**
     * The offline path: recorded states replayed against a revised question
     * schema. Nothing is waiting on the answer, so this is where retries and
     * `Retry-After` belong.
     */
    async replay({ state, questions, maxRetries = 3, deadlineMs: ms = 30000 } = {}) {
      validateQuestions(questions);
      for (let attempt = 0; ; attempt++) {
        await spend();
        try {
          return await post({ model, state, questions }, ms);
        } catch (err) {
          const retryable = err instanceof DeadlineExceeded || (err instanceof APIError && err.retryable);
          if (!retryable || attempt >= maxRetries) throw err;
          const after = err instanceof RateLimitError ? err.retryAfterMs : undefined;
          await sleep(after ?? Math.min(500 * 2 ** attempt, 5000));
        }
      }
    },
  };
}

/** A retryable API error as a log row: status, the service's error type and message, how long it asked us to wait. */
function describeMiss(err) {
  const error = isRecord(err.body) && isRecord(err.body.error) ? err.body.error : {};
  return { kind: 'status', status: err.status, type: error.type ?? error.code ?? null,
    message: String(error.message ?? err.message).slice(0, 200), retryAfterMs: parseRetryAfter(err.headers) ?? null,
    requestId: err.requestId ?? null };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const safeJson = (text) => { try { return JSON.parse(text); } catch { return text; } };

// ------------------------------------------------------------- questions

/** 0–1 probability. `criteria` describes what true and false mean. */
export const noul = (instructions, criteria) => ({ type: 'noul', instructions, criteria });

/** Named alternatives. `criteria` maps each label to what it means. */
export const choice = (instructions, criteria) => {
  if (Array.isArray(criteria)) throw new DrexError('choice criteria must be a map of labels to descriptions');
  return { type: 'choice', instructions, criteria };
};

function validateQuestions(questions) {
  if (!questions || Object.keys(questions).length === 0) throw new DrexError('at least one question is required');
  for (const [name, q] of Object.entries(questions)) {
    if (q.type !== 'score') continue;
    if (!Array.isArray(q.criteria)) throw new DrexError(`score question "${name}" needs a list of criteria`);
    if (q.criteria.length < 2) throw new DrexError(`score question "${name}" has ${q.criteria.length} criteria; at least two are required`);
  }
}
