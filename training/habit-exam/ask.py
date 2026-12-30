"""The habit exam (training/train/habit_exam.py) asked of one or more saved models: mistakes per habit and side, and the score.
From the repo root, about 80 s a model at two loops on the laptop:
  training/serve/.venv/Scripts/python.exe -I training/habit-exam/ask.py <model dir>... [--k 2] [--save-base]
--save-base writes the first model's counts to habit-exam-base.json, which the trainer measures against: ask the model that plays today
again after every rebuild of the questions. Nothing else may use the graphics card meanwhile."""
import argparse, importlib.util, json, sys, time
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "train"))
import torch
import habit_exam as H

ap = argparse.ArgumentParser()
ap.add_argument("models", nargs="+"); ap.add_argument("--k", type=int, default=2); ap.add_argument("--save-base", action="store_true")
args = ap.parse_args()
rows, _ = H.load(HERE)
results = {}
for n, folder in enumerate(args.models):
    folder = str(Path(folder).resolve())
    spec = importlib.util.spec_from_file_location(f"encoder_{n}", folder + "/vela3_encoder.py")
    module = importlib.util.module_from_spec(spec); sys.modules[spec.name] = module
    sys.path.insert(0, folder); spec.loader.exec_module(module); sys.path.pop(0)
    m = module.DecisionEncoder.load(folder); m.encoder.to(torch.bfloat16); m.eval().cuda()
    if getattr(m, "loop", None) is not None:
        m.loop.k = args.k
    asked = [r["questions"]["action"] for r in rows]
    recs = [m.encode(r["state"], {"type": "choice", "instructions": q["instructions"], "criteria": q["options"]}) for r, q in zip(rows, asked)]
    picks, t0 = [None] * len(rows), time.time()
    order = sorted(range(len(recs)), key=lambda i: len(recs[i]["ids"]))
    for i in range(0, len(order), 8):
        part = order[i:i + 8]
        with torch.inference_mode():
            for j, probs in zip(part, m.forward_recs([recs[j] for j in part])):
                p = [float(x) for x in probs]; picks[j] = recs[j]["names"][p.index(max(p))]
    cells = results[Path(folder).name] = H.tally(rows, picks)
    print(f"{Path(folder).name} at {args.k} loops: score {H.score(cells)}, {time.time() - t0:.0f} s; picks {Counter(picks).most_common(8)}", flush=True)
    if args.save_base and n == 0:
        (HERE / H.BASE_FILE).write_text(json.dumps(cells, indent=1) + "\n", encoding="utf8", newline="\n")
    del m; torch.cuda.empty_cache()
print("| habit | side | rows | " + " | ".join(results) + " |\n|---|---|---|" + "---|" * len(results))
for habit in sorted({r["habit"] for r in rows}):
    for side in H.SIDES:
        k = next(iter(results.values()))[habit][side][1]
        if k:
            print(f"| {habit} | {side} | {k} | " + " | ".join(f"{100 * c[habit][side][0] / k:.0f}%" for c in results.values()) + " |")
