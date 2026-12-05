"""python -I vela_server.py --model PATH [--port 8090] [--no-bf16] [--no-compile] [--max-batch N] [--token-budget N] [--record PATH]

bf16 and compile are on, one question per batch and no request log, unless told otherwise (the owner, 12-05: "i want
to bake them in as the defaults")."""
import argparse, json, os, queue, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace

os.environ.setdefault("TORCHINDUCTOR_CACHE_DIR", str(Path(__file__).resolve().parents[1] / "compile-cache"))
import torch

STATS = {"batches": 0, "requests": 0, "gpu_s": 0.0}


class Compiled(torch.nn.Module):
    def __init__(self, enc, pad_id, bucket=128, max_len=2560, max_rows=3):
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
    __slots__ = ("state", "questions", "done", "result", "error")

    def __init__(self, state, questions):
        self.state, self.questions = state, questions
        self.done = threading.Event()
        self.result = self.error = None


def answer_batch(m, jobs):
    recs, owner = [], []
    for ji, j in enumerate(jobs):
        st = None
        for k, q in j.questions.items():
            if st is None:
                st = m._ids(VE.to_row("q", j.state, q)["parts"][0]["text"])
            recs.append(m.encode(j.state, q, st)); owner.append((ji, k))
    probs = m.forward_recs(recs)
    out = [{"answers": {}, "usage": {"input_tokens": 0}} for _ in jobs]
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


def gpu_worker(m, q, max_batch, max_wait, ready):
    if isinstance(m.encoder, Compiled):
        m.encoder.warm_up(m.device)
    for _ in range(3):
        with torch.inference_mode():
            m.predict("warm up", {"x": {"type": "noul", "instructions": "Is this a test?"}})
    ready.set()
    while True:
        jobs = [q.get()]
        deadline = time.perf_counter() + max_wait
        while len(jobs) < max_batch:
            left = deadline - time.perf_counter()
            if left <= 0:
                break
            try:
                jobs.append(q.get(timeout=left))
            except queue.Empty:
                break
        t0 = time.perf_counter()
        try:
            with torch.inference_mode():
                for j, o in zip(jobs, answer_batch(m, jobs)):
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


def make_handler(q, record):
    lock = threading.Lock()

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
            try:
                req = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
                questions = req["questions"]
                if not isinstance(questions, dict) or not questions:
                    raise ValueError("questions must be a non-empty object")
            except Exception as e:
                return self._send(400, {"error": f"bad request: {e}"})
            if record:
                with lock, open(record, "a", encoding="utf-8") as f:
                    f.write(json.dumps(req) + "\n")
            job = Job(req.get("state"), questions)
            q.put(job)
            job.done.wait()
            if job.error:
                return self._send(500, {"error": job.error})
            self._send(200, {"model": "vela3-fast", **job.result})

    return H


def main():
    global VE
    p = argparse.ArgumentParser()
    p.add_argument("--model", required=True)
    p.add_argument("--host", default="127.0.0.1")
    p.add_argument("--port", type=int, default=8090)
    p.add_argument("--max-batch", type=int, default=1)
    p.add_argument("--max-wait-ms", type=float, default=3.0)
    p.add_argument("--token-budget", type=int, default=16384)
    p.add_argument("--record", default="")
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
    sys.path.insert(0, "C:/LF2-Remastered/neon-plan/r4")
    from sealed_lock import model_digest
    STATS["sha256"] = model_digest(a.model)
    STATS["bf16"], STATS["compile"] = bool(a.bf16), bool(a.compile)
    if a.compile:
        m.encoder = Compiled(m.encoder, m.tok.pad_token_id)
    q = queue.Queue()
    ready = threading.Event()
    threading.Thread(target=gpu_worker, args=(m, q, a.max_batch, a.max_wait_ms / 1000, ready), daemon=True).start()
    ready.wait()
    ThreadingHTTPServer.request_queue_size = 128
    srv = ThreadingHTTPServer((a.host, a.port), make_handler(q, a.record))
    srv.daemon_threads = True
    print(f"listening on http://{a.host}:{a.port}/v1/systemone", flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
