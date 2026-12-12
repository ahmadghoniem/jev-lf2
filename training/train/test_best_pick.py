"""python -I train/test_best_pick.py: the probe-gated checkpoint pick, its saved best model, resume and the final reload, run
from train.py's own code on a tiny model (replaces test_best_head.py with the head, removed 2026-12-05)."""
import ast, hashlib, json, os, random, shutil, tempfile, types
from pathlib import Path

import torch
from safetensors.torch import load_file, save_file

TRAIN_DIR = Path(__file__).resolve().parent
# banded_pick now delegates the pick math to pick_reason.banded_pick_decision (shared with run.sh's
# START_WON reason); exec that module into the namespaces so the extracted banded_pick still runs.
pick_reason_src = (TRAIN_DIR / "pick_reason.py").read_text(encoding="utf8")
tree = ast.parse((TRAIN_DIR / "train.py").read_text(encoding="utf8"))
names = {"save", "best_meta", "banded_pick", "promote", "pick_key", "hard_blunders", "probe_pick", "eval_all",
         "save_resume_state", "validate_resume_selection"}
functions = [n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name in names]
loop = next(n for n in tree.body if isinstance(n, ast.While))
scheduled = next(n for n in loop.body if isinstance(n, ast.If) and any(
    isinstance(x, ast.Call) and isinstance(x.func, ast.Name) and x.func.id == "eval_all" for x in ast.walk(n)))
resume = next(n for n in tree.body if isinstance(n, ast.If) and isinstance(n.test, ast.Compare)
              and isinstance(n.test.left, ast.Name) and n.test.left.id == "resume_file")
final_start = next(i for i, n in enumerate(tree.body) if isinstance(n, ast.ImportFrom) and n.module == "safetensors.torch")
compile_nodes = lambda nodes: compile(ast.Module(body=nodes, type_ignores=[]), str(TRAIN_DIR / "train.py"), "exec")
scheduled_code, resume_code, final_code = compile_nodes([scheduled]), compile_nodes([resume]), compile_nodes(tree.body[final_start:])


class Tiny(torch.nn.Module):
    def __init__(self):
        super().__init__()
        self.backbone = torch.nn.Linear(1, 1)
        self.loop = None


def run(case):
    with tempfile.TemporaryDirectory() as td:
        root = Path(td)
        model = root / "input"; model.mkdir()
        (model / "config.json").write_text('{"decision": {"head": false}}', encoding="utf8")
        out = root / "out"; out.mkdir()
        events = []
        m = Tiny()
        opt = torch.optim.AdamW(m.parameters())
        sched = torch.optim.lr_scheduler.LambdaLR(opt, lambda _: 1)
        args = types.SimpleNamespace(model=str(model), data=str(root), variant="", numbers="", select="val", pick="probes",
                                     keep_evals=False, eval_every=1, sealed="off", tie_band=0.0)

        def log(**kw):
            events.append(kw)
            with (out / "log.jsonl").open("a", encoding="utf8") as f:
                f.write(json.dumps(kw) + "\n")

        ns = dict(torch=torch, json=json, os=os, shutil=shutil, random=random, Path=Path, args=args, m=m,
                  TRAINER_DIR=root, OUT=out, RESUME_PATH=out / "resume.pt", LOOP_SERVE_K=1, RUN_SETTINGS={},
                  USE_GUARDED=True, flips_dev=[1], val=[1], fact_test=[], BLUNDER_FILES=[], blunder_rows={}, HELD=set(),
                  PLANNED_FAMILIES=set(), clash_probes=[1],
                  multifact_probes=[], eval_history=[], best_ckpt=None, best_legacy=None, opt=opt, sched=sched,
                  STREAM=types.SimpleNamespace(s={}), loop_rng=random.Random(0), fact_order=[], flip_order=[],
                  base_total=2, total=2, extended=False, step=1, DEV="cpu", set_eval_loop=lambda: None,
                  sync_to_save_dir=lambda _: None, sha256_of=lambda p: hashlib.sha256(p.read_bytes()).hexdigest(),
                  log=log, run_sealed_eval_and_report=lambda **kw: None,
                  report_scenarios=lambda *a, **kw: None)  # the scenario report is logged only; it never picks

        def evaluate(rows, name, list_on=True, return_preds=False, **kw):
            good = float(m.backbone.weight.item()) < 5
            res = {"action": {"top1": 1.0 if good else 0.0, "kl": 0.0 if good else 9.0}}
            preds = [{"row": {"rk": "pos"}, "hit": int(good), "blocked": [], "names": [], "pred": "wait"}]
            return (res, preds) if return_preds else res

        def eval_flips(rows, name):
            log(event="eval_flips", split=name, synthetic={"joint": 0.99 if float(m.backbone.weight.item()) < 5 else 0.1})
            return {}

        def probe_score(rows, name):
            if not rows:
                return None
            w = float(m.backbone.weight.item())
            # The only eligibility rule is the 15% ungraded-picks check (recipe after council
            # lf2-recipe); the flip, blunder and head gates are diagnostics only.
            return {"score": 0.9 if w < 0.5 else 0.6 if w < 5 else 0.2,
                    "graded_n": 10, "ungraded_rate": 0.2 if case == "ineligible_fallback" else 0.0}

        ns.update(evaluate=evaluate, eval_flips=eval_flips, probe_score=probe_score)
        exec(compile(pick_reason_src, str(TRAIN_DIR / "pick_reason.py"), "exec"), ns)
        exec(compile_nodes(functions), ns)
        log(event="start", args={"pick": "probes", "steps": 2})
        with torch.no_grad():
            m.backbone.weight.fill_(1)
        exec(scheduled_code, ns)
        chosen = next(e for e in events if e["event"] == "select_score")
        assert ns["best_ckpt"]["step"] == 1 and chosen["eligible"] == (case != "ineligible_fallback")
        assert "gate_head" not in chosen and "head" not in chosen
        if case == "ineligible_fallback":
            with torch.no_grad():
                m.backbone.weight.fill_(0)
            ns["step"] = 2
            exec(scheduled_code, ns)
            assert ns["best_ckpt"]["step"] == 2 and not ns["best_ckpt"]["eligible"]
            assert json.loads((out / "best" / "best_meta.json").read_text())["eligible"] is False
            return
        assert load_file(str(out / "best" / "model.safetensors"))
        assert not json.loads((out / "best" / "config.json").read_text()).get("decision", {}).get("head")
        with torch.no_grad():
            m.backbone.weight.fill_(9)
        ns["step"] = 2
        exec(scheduled_code, ns)
        assert ns["best_ckpt"]["step"] == 1
        if case != "straight":
            ns["save_resume_state"](2, 2, False, [], 0, [], 0, [], 0, 0, ns["eval_history"], ns["best_ckpt"], None)
            rp = out / "resume.pt"
            ckpt = torch.load(str(rp), map_location="cpu", weights_only=False)
            if case == "old_settings":
                ckpt.pop("selection_settings")
            if case == "head_run":
                ckpt["selection_settings"]["head_gate_required"] = True
            torch.save(ckpt, str(rp))
            if case == "bad_weights":
                changed = load_file(str(out / "best" / "model.safetensors"))
                changed["backbone.weight"].fill_(9)
                save_file(changed, str(out / "best" / "model.safetensors"))
            if case == "missing":
                (out / "best" / "model.safetensors").unlink()
            if case == "mismatch":
                p = out / "best" / "best_meta.json"
                meta = json.loads(p.read_text(encoding="utf8")); meta["step"] = 2
                p.write_text(json.dumps(meta), encoding="utf8")
            if case == "no_meta":
                (out / "best" / "best_meta.json").unlink()
            if case == "pick_changed":
                args.pick = "part2"
            if case == "guard_changed":
                ns["USE_GUARDED"] = False
            ns["resume_file"] = rp
            if case in ("missing", "mismatch", "no_meta", "bad_weights", "pick_changed", "guard_changed", "old_settings",
                        "head_run"):
                with torch.no_grad():
                    m.backbone.weight.fill_(42)
                try:
                    exec(resume_code, ns)
                except (RuntimeError, FileNotFoundError) as e:
                    assert any(w in str(e).lower() for w in ("best", "selection", "head")), e
                    if case in ("old_settings", "head_run", "pick_changed", "guard_changed"):
                        assert float(m.backbone.weight.item()) == 42, "refused only after loading weights"
                    return
                raise AssertionError("resume accepted a missing or mismatched best checkpoint or settings")
            exec(resume_code, ns)
            if case == "final_missing":
                (out / "best" / "model.safetensors").unlink()
                try:
                    exec(final_code, ns)
                except RuntimeError as e:
                    assert "best" in str(e).lower()
                    return
                raise AssertionError("final reload accepted a missing best checkpoint")
        events.clear()
        exec(final_code, ns)
        assert [e for e in events if e["event"] == "eval_flips"][-1]["synthetic"]["joint"] == 0.99
        assert next(e for e in events if e["event"] == "select_score") == chosen
        assert ns["final_res"]["pick"]["step"] == 1 and ns["final_res"]["action"] == {"top1": 1.0, "kl": 0.0}


failures = []
for case in ("straight", "resumed", "missing", "mismatch", "no_meta", "bad_weights", "final_missing", "pick_changed",
             "guard_changed", "ineligible_fallback", "old_settings", "head_run"):
    try:
        run(case)
        print(f"ok {case}")
    except Exception as e:
        failures.append(case)
        print(f"FAIL {case}: {type(e).__name__}: {e}")

# Step 0 (the untrained start) competes in the pick: banded_pick no longer drops it, and only
# the 15% ungraded-picks rule decides eligibility.
ns_step0 = {}
exec(compile(pick_reason_src, str(TRAIN_DIR / "pick_reason.py"), "exec"), ns_step0)
exec(compile_nodes([n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "banded_pick"]), ns_step0)
banded = ns_step0["banded_pick"]
# Step 0 (the untrained start) always competes and is the floor: a trained
# checkpoint wins only when eligible and at or above step 0's probe_mean, so a
# checkpoint below step 0 can never win through the tie band, and an
# all-ineligible history keeps step 0 (nothing exported, run.sh writes START_WON).
step0_cases = [
    ("step0_wins", [{"step": 0, "eligible": True, "score": 0.8, "probe_mean": 0.8, "val_pos_top1": 0.7},
                      {"step": 40, "eligible": True, "score": 0.7, "probe_mean": 0.7, "val_pos_top1": 0.6}], 0),
    ("trained_wins_above", [{"step": 0, "eligible": True, "score": 0.7, "probe_mean": 0.7, "val_pos_top1": 0.6},
                               {"step": 40, "eligible": True, "score": 0.8, "probe_mean": 0.8, "val_pos_top1": 0.6}], 40),
    ("below_band_still_loses", [{"step": 0, "eligible": True, "score": 0.8, "probe_mean": 0.8, "val_pos_top1": 0.7},
                                   {"step": 40, "eligible": True, "score": 0.79, "probe_mean": 0.76, "val_pos_top1": 0.6}], 0),
    ("all_ineligible_step0", [{"step": 0, "eligible": False, "score": 0.9, "probe_mean": 0.9, "val_pos_top1": 0.8},
                                 {"step": 40, "eligible": False, "score": 0.95, "probe_mean": 0.95, "val_pos_top1": 0.6}], 0),
    ("ineligible_step0_blocks_eligible_lower", [{"step": 0, "eligible": False, "probe_mean": 0.9},
                                                  {"step": 40, "eligible": True, "probe_mean": 0.85}], 0),
    ("ineligible_step0_allows_eligible_higher", [{"step": 0, "eligible": False, "probe_mean": 0.8},
                                                  {"step": 40, "eligible": True, "probe_mean": 0.9}], 40),
    ("ineligible_step0_wins_tie_break", [{"step": 0, "eligible": False, "probe_mean": 0.8, "family_mean": 0.9},
                                          {"step": 40, "eligible": True, "probe_mean": 0.81, "family_mean": 0.8}], 0),
    ("ineligible_trained_loses", [{"step": 0, "eligible": True, "score": 0.7, "probe_mean": 0.7, "val_pos_top1": 0.6},
                                     {"step": 40, "eligible": False, "score": 0.9, "probe_mean": 0.9, "val_pos_top1": 0.6}], 0),
    ("step0_tied_prefers_earlier", [{"step": 0, "eligible": True, "score": 0.8, "probe_mean": 0.75, "val_pos_top1": 0.7},
                                       {"step": 40, "eligible": True, "score": 0.8, "probe_mean": 0.75, "val_pos_top1": 0.7}], 0),
]
for name, history, want in step0_cases:
    try:
        win, tied = banded(history, 0.05)
        assert win["step"] == want, f"won step {win['step']}, tied {tied}"
        print(f"ok banded_pick {name}")
    except Exception as e:
        failures.append(f"banded_pick {name}")
        print(f"FAIL banded_pick {name}: {type(e).__name__}: {e}")
if failures:
    raise SystemExit(1)
