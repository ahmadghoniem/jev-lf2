"""python -I vela_server.py --model PATH [--port 8090] [--no-bf16] [--no-compile] [--token-budget N]

bf16 and compile are on (the owner, 12-05: "i want to bake them in as the defaults"). One ask is answered at a time and
nothing is logged, with no flag for either (the owner, 12-05: "don't make it behind a flag"): the harness sends one
question per ask, and each game's judgements.jsonl already keeps every question with its answer."""
import argparse, json, os, queue, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace

os.environ.setdefault("TORCHINDUCTOR_CACHE_DIR", str(Path(__file__).resolve().parents[1] / "compile-cache"))
import torch

STATS = {"batches": 0, "requests": 0, "gpu_s": 0.0}


class Compiled(torch.nn.Module):
    # max_rows=1: one question at a time, end to end (CLAUDE.md, the owner 12-05); no batching without the owner's go.
    # jev-harness/scripts/check-one-question.mjs fails if this or gpu_worker's one-job loop changes.
    def __init__(self, enc, pad_id, bucket=128, max_len=2560, max_rows=1):
        super().__init__()
        torch._dynamo.config.recompile_limit = torch._dynamo.config.cache_size_limit = 128
        self.enc, self.pad_id, self.bucket, self.max_len, self.max_rows = enc, pad_id, bucket, max_len, max_rows
        self.fn = torch.compile(enc, mode="reduce-overhead", dynamic=False)
        self.warm = set()

    def _run(self, x, attention_mask):
        pos = torch.arange(x.shape[1], device=x.device)[None].expand(x.shape[0], -1)
        return self.fn(input_ids=x, attention_mask=attention_mask, position_ids=pos).last_hidden_state

    def forward(self, input_ids=None, attention_mask=None):
        x = input_ids
        b, w = x.shape[:2]; W = -(-w // self.bucket) * self.bucket
        if (b, W) not in self.warm:
            return self.enc(input_ids=input_ids, attention_mask=attention_mask)
        if W > w:
            x = torch.nn.functional.pad(x, (0, W - w), value=self.pad_id)
            attention_mask = torch.nn.functional.pad(attention_mask, (0, W - w))
        return SimpleNamespace(last_hidden_state=self._run(x, attention_mask)[:, :w].clone())

    def warm_up(self, device):
        t = time.perf_counter()
        with torch.inference_mode(), torch.autocast("cuda", dtype=torch.bfloat16):
            for b in range(1, self.max_rows + 1):
                for W in range(self.bucket, self.max_len + 1, self.bucket):
                    ids = torch.full((b, W), self.pad_id, dtype=torch.long, device=device)
                    for _ in range(3):
                        self._run(ids, torch.ones_like(ids))
                    self.warm.add((b, W))
                    print(f"compiled {b} x {W} at {time.perf_counter() - t:.0f} s", flush=True)


class Job:
    __slots__ = ("state", "questions", "done", "result", "error", "queued")

    def __init__(self, state, questions):
        self.state, self.questions = state, questions
        self.done = threading.Event()
        self.result = self.error = None
        self.queued = time.perf_counter()


def answer_batch(m, jobs):
    # Each answer reports where the server's time went (the owner, 12-15: "if we can shorten the time by improving smth
    # out of the model's work that would be a huge win"): text to tokens, then the model.
    t0 = time.perf_counter()
    recs, owner = [], []
    for ji, j in enumerate(jobs):
        st = None
        for k, q in j.questions.items():
            if st is None:
                st = m._ids(VE.to_row("q", j.state, q)["parts"][0]["text"])
            recs.append(m.encode(j.state, q, st)); owner.append((ji, k))
    t1 = time.perf_counter()
    probs = m.forward_recs(recs)
    t2 = time.perf_counter()
    timing = {"tokenize_ms": round((t1 - t0) * 1000, 1), "model_ms": round((t2 - t1) * 1000, 1)}
    out = [{"answers": {}, "usage": {"input_tokens": 0}, "timing": dict(timing)} for _ in jobs]
    for (ji, k), r, p in zip(owner, recs, probs):
        q = jobs[ji].questions[k]
        if q["type"] == "noul":
            a = {"type": "noul", "noul": float(p[r["names"].index("yes")])}
        else:
            pr = {n: float(v) for n, v in zip(r["names"], p)}
            c = max(pr, key=pr.get)
            a = {"type": "choice", "choice": c, "confidence": pr[c], "probabilities": pr}
        out[ji]["answers"][k] = a
        out[ji]["usage"]["input_tokens"] += len(r["ids"])
    return out


def gpu_worker(m, q, ready):
    if isinstance(m.encoder, Compiled):
        m.encoder.warm_up(m.device)
    for _ in range(3):
        with torch.inference_mode():
            m.predict("warm up", {"x": {"type": "noul", "instructions": "Is this a test?"}})
    ready.set()
    while True:
        jobs = [q.get()]
        t0 = time.perf_counter()
        try:
            with torch.inference_mode():
                for j, o in zip(jobs, answer_batch(m, jobs)):
                    o["timing"]["queue_ms"] = round((t0 - j.queued) * 1000, 1)
                    j.result = o
        except Exception as e:
            for j in jobs:
                j.error = f"{type(e).__name__}: {e}"
            print(f"batch of {len(jobs)} failed: {e!r}", file=sys.stderr, flush=True)
        dt = time.perf_counter() - t0
        STATS["batches"] += 1; STATS["requests"] += len(jobs); STATS["gpu_s"] += dt
        print(f"batch {len(jobs)} in {dt * 1000:.0f} ms", flush=True)
        for j in jobs:
            j.done.set()


def make_handler(q):
    class H(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *a):
            pass

        def _send(self, code, obj):
            b = json.dumps(obj).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(b)))
            self.end_headers()
            self.wfile.write(b)

        def do_GET(self):
            if self.path == "/health":
                return self._send(200, {"status": "ok", **STATS})
            self._send(404, {"error": "not found"})

        def do_POST(self):
            if self.path not in ("/v1/systemone", "/v1/decisions"):
                return self._send(404, {"error": "not found"})
            started = time.perf_counter()
            try:
                req = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
                questions = req["questions"]
                if not isinstance(questions, dict) or not questions:
                    raise ValueError("questions must be a non-empty object")
            except Exception as e:
                return self._send(400, {"error": f"bad request: {e}"})
            job = Job(req.get("state"), questions)
            q.put(job)
            job.done.wait()
            if job.error:
                return self._send(500, {"error": job.error})
            # The whole stay in the server, reading the request included; the rest of the harness's round trip is
            # the network and the two JSON encodings.
            job.result["timing"]["server_ms"] = round((time.perf_counter() - started) * 1000, 1)
            self._send(200, {"model": "vela3-fast", **job.result})

    return H


def main():
    global VE
    p = argparse.ArgumentParser()
    p.add_argument("--model", required=True)
    p.add_argument("--host", default="127.0.0.1")
    p.add_argument("--port", type=int, default=8090)
    p.add_argument("--token-budget", type=int, default=16384)
    p.add_argument("--bf16", action=argparse.BooleanOptionalAction, default=True)
    p.add_argument("--compile", action=argparse.BooleanOptionalAction, default=True)
    a = p.parse_args()
    sys.path.insert(0, a.model)
    import vela3_encoder as VE
    t = time.perf_counter()
    m = VE.DecisionEncoder.load(a.model, token_budget=a.token_budget)
    if a.bf16:
        m.encoder.to(torch.bfloat16)
    print(f"loaded on {m.device} in {time.perf_counter() - t:.1f}s, vram {torch.cuda.memory_allocated() / 2**30:.2f} GiB", flush=True)
    dc = getattr(m, "decision_cfg", {}) or {}
    if dc.get("calc"):
        sys.exit(f"{a.model} has a calc head, removed on 2026-12-04: the harness no longer sends its numbers")
    print(f"student variant {dc.get('variant', 'calc')}", flush=True)
    STATS["model"] = os.path.basename(os.path.normpath(a.model))
    STATS["variant"] = dc.get("variant", "calc")
    STATS["numbers"] = dc.get("numbers", "unknown")
    STATS["loop"] = dc.get("loop")
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "train"))
    from sealed_lock import model_digest
    STATS["sha256"] = model_digest(a.model)
    STATS["bf16"], STATS["compile"] = bool(a.bf16), bool(a.compile)
    if a.compile:
        m.encoder = Compiled(m.encoder, m.tok.pad_token_id)
    q = queue.Queue()
    ready = threading.Event()
    threading.Thread(target=gpu_worker, args=(m, q, ready), daemon=True).start()
    ready.wait()
    ThreadingHTTPServer.request_queue_size = 128
    srv = ThreadingHTTPServer((a.host, a.port), make_handler(q))
    srv.daemon_threads = True
    print(f"listening on http://{a.host}:{a.port}/v1/systemone", flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
