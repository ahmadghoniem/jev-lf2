"""Replay saved game questions through a single running server, one at a time."""
import argparse
import json
import statistics
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RUNS = ROOT / "jev-harness" / "runs"
HERE = Path(__file__).resolve().parent


def lines(path):
    with path.open(encoding="utf-8-sig") as file:
        return [json.loads(line) for line in file if line.strip()]


def attacks(action):
    return bool(action) and (action.startswith("special_") or action in {
        "shoot", "punch", "rush_attack", "dash_attack", "run_attack", "jump_attack"})


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("depth", type=int, choices=(1, 2, 3))
    parser.add_argument("--port", type=int, default=8092)
    args = parser.parse_args()
    results = []
    skipped = 0
    games = [row["run"] for row in lines(RUNS / "paired-t5-loop.jsonl")
             if row.get("run") and row.get("status") == 0]
    for game in games:
        directory = RUNS / game
        ticks = lines(directory / "ticks.jsonl")
        schemas = {}
        for row in lines(directory / "judgements.jsonl"):
            if not row.get("state") or not row.get("criteria", {}).get("action") or not row.get("schema"):
                skipped += 1
                continue
            schema_id = row["schema"]
            if schema_id not in schemas:
                schemas[schema_id] = json.loads((directory / f"schema-{schema_id}.json").read_text(encoding="utf8"))
            base = schemas[schema_id]["action"]
            own = (row.get("questions") or {}).get("action") or {}
            question = {**base, **own}
            body = json.dumps({"state": row["state"], "questions": {"action": question}}).encode()
            request = urllib.request.Request(f"http://127.0.0.1:{args.port}/v1/systemone", data=body,
                                             headers={"content-type": "application/json"})
            started = time.perf_counter()
            try:
                with urllib.request.urlopen(request, timeout=60) as response:
                    answer = json.load(response)["answers"]["action"]
                error = None
            except (OSError, ValueError, KeyError) as exc:
                answer = None
                error = str(exc)
            latency = (time.perf_counter() - started) * 1000
            previous = [tick for tick in ticks if tick.get("t", 0) <= row["t"] and tick.get("source") == "student"]
            prior = previous[-1] if previous else None
            setup = None
            if prior and attacks(prior.get("action")) and prior.get("action") != row.get("action"):
                index = ticks.index(prior)
                first = index
                while first and ticks[first - 1].get("action") == prior["action"] and ticks[first - 1].get("source") == "student":
                    first -= 1
                span = ticks[first:index + 1]
                if len(span) <= 15 and not any(t.get("pressed") for t in span):
                    setup = prior["action"]
            results.append({"run": game, "tick": row["tick"], "latency_ms": latency,
                            "logged_pick": row.get("action"), "setup_candidate": setup,
                            "answer": answer, "error": error})
        print(f"K{args.depth} {game}: {len(results)} questions", flush=True)
    output = HERE / f"loop-depth-k{args.depth}.json"
    output.write_text(json.dumps({"depth": args.depth, "skipped": skipped, "results": results}), encoding="utf8")
    durations = sorted(r["latency_ms"] for r in results if not r["error"])
    print(f"saved {output}; {len(durations)} successful, {skipped} skipped; "
          f"p50={statistics.median(durations):.1f}ms p90={durations[int(.9 * (len(durations)-1))]:.1f}ms")


if __name__ == "__main__":
    main()
