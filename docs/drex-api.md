# Drex API: what the harness relies on (read 2026-10-10)

From https://console.nace.ai/docs/drex (guides, reference, API reference, TypeScript SDK). Pages
were read through summaries, so check a page before relying on an exact figure.

## Compared with Jev

- Wire-compatible: same `POST /v1/systemone`, body `{ model, state, questions }`, question types
  `noul`, `choice`, `score`, and answer shapes. `jev-*` model names get a 422.
- `instructions` must be a string; criteria descriptions strings (`score` levels never null).
- `state` may be any JSON value; text and JSON cost the same tokens but shifted a `noul` by 0.13 in
  the docs' test, so keep one format when comparing runs.
- Request id: body `request_id`, headers `x-request-id` and (compat) `x-typesafe-request-id`.
- Response adds `evaluation_time_ms` (model time only) and `usage.input_tokens` (billed).
  A 200 also carries `server-timing`.
- New statuses: 402 (`insufficient_credit`, `payment_required`, not retryable) and 529
  (`overloaded`: capacity, limiter down, model timeout at 55 s, or paused).

## Models

| Model | State limit | State + longest question | Fast fleet up to |
|---|---|---|---|
| `drex-max` (Drex Max 1.1 per the models page, 2026-10-28; default from 2026-10-19, the user; limits not yet read) | ? | ? | ? |
| `drex-v2.0` (used 2026-10-13 to 10-19; limits not yet read) | ? | ? | ? |
| `drex-v1.5` (`drex-latest` on 2026-10-13) | 131,072 tokens | 139,264 | 8,192 tokens of state (16,383 with the longest question) |
| `drex-v1.0` | 32,768 | 32,768 | 4,096 |

An id that is not listed (`drex-max-1.1`, `drex-max-v1.1`) is answered by `drex-v2.0` with a 200,
not refused; check `model` in the reply (2026-10-28).

Beyond the fast-fleet size a request goes to the long fleet. No latency figures are published.
Measured 2026-10-10 (scratch/state-size-latency.mjs, no longer in the repo; recorded asks with a synthetic event list
added, 8-14 asks per size, median reply): 1,185 input tokens 428 ms, 2,308 487-549 ms, 4,196
619 ms, 9,866 782 ms, 18,911 1,060 ms, 36,352 1,585 ms. About 50 ms per extra 1,000 tokens at
game sizes; `evaluation_time_ms` stayed 40-370 ms, so most of the growth is outside the model.
Up to 512 questions and 1 MiB per request; about 24 tokens per extra question.

## Limits (per account, all keys share them)

| Tier | Requests a minute (sliding 60 s) | In flight |
|---|---|---|
| Free (until the first top-up) | 120 | 8 |
| Paid | 600 | 16 |

- Over the minute limit: 429 `rate_limit_error`, `retry-after-ms` = time until the oldest request
  leaves the window, at least 1000. Over the in-flight limit: 429, `retry-after-ms: 1000`.
  Shared capacity full: 529, `retry-after-ms: 2000`.
- 401, 402 and rate-limited requests do not count toward the limit; a 422 does.
- No `x-ratelimit-*` headers.

## Price

$0.05 per million input tokens on `drex-v1.5`; output is free; only 200s are billed. A game of
~170 asks at ~600 tokens is about $0.005.

## Advice from the docs that applies to us

- Do not hedge with duplicate parallel requests (each 200 is billed).
- Honour `retry-after-ms`; cap concurrency at the tier's in-flight limit.
- For `choice`, read `probabilities` when the top labels are close; `confidence` is an average, not
  the top probability.
