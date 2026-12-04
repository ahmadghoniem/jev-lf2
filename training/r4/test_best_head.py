import ast, hashlib, json, os, random, shutil, tempfile, types
from pathlib import Path

import torch
from safetensors.torch import load_file, save_file

R4 = Path(__file__).resolve().parent
tree = ast.parse((R4 / "train_r4.py").read_text(encoding="utf8"))
names = {"save", "save_train_head", "best_meta", "banded_pick", "promote", "pick_key", "hard_blunders", "grade_head_results", "touchup_pick", "eval_all", "save_resume_state", "head_dev_identity", "validate_resume_selection", "recover_head_results"}
functions = [n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name in names]
loop = next(n for n in tree.body if isinstance(n, ast.While))
scheduled = next(n for n in loop.body if isinstance(n, ast.If) and any(
    isinstance(x, ast.Call) and isinstance(x.func, ast.Name) and x.func.id == "eval_all" for x in ast.walk(n)))
resume = next(n for n in tree.body if isinstance(n, ast.If) and isinstance(n.test, ast.Compare)
              and isinstance(n.test.left, ast.Name) and n.test.left.id == "resume_file")
final_start = next(i for i, n in enumerate(tree.body) if isinstance(n, ast.ImportFrom) and n.module == "safetensors.torch")
compile_nodes = lambda nodes: compile(ast.Module(body=nodes, type_ignores=[]), str(R4 / "train_r4.py"), "exec")
scheduled_code = compile_nodes([scheduled])
resume_code = compile_nodes([resume])
final_code = compile_nodes(tree.body[final_start:])


class Tiny(torch.nn.Module):
    def __init__(self):
        super().__init__()
        self.backbone = torch.nn.Linear(1, 1)
        self.consequence = torch.nn.Linear(1, 1)
        self.head = True
        self.loop = None


def run(case):
    with tempfile.TemporaryDirectory() as td:
        root = Path(td)
        model = root / "input"
        model.mkdir()
        (model / "config.json").write_text('{}', encoding="utf8")
        data = root / "data"
        data.mkdir()
        (data / "head-val.jsonl").write_text('{"row": 1}\n', encoding="utf8")
        (data / "easier-head-val.jsonl").write_text('{"row": 2}\n', encoding="utf8")
        out = root / "out"
        out.mkdir()
        events = []
        m = Tiny()
        opt = torch.optim.AdamW(m.parameters())
        sched = torch.optim.lr_scheduler.LambdaLR(opt, lambda _: 1)
        args = types.SimpleNamespace(model=str(model), data=str(data), variant="", numbers="", head_dev="head-val", select="val",
                                     pick="touchup", keep_evals=False, eval_every=1, sealed="off", tie_band=0.0,
                                     no_step0_eval=False)
        def log(**kw):
            events.append(kw)
            with (out / "log.jsonl").open("a", encoding="utf8") as f:
                f.write(json.dumps(kw) + "\n")
        ns = dict(torch=torch, json=json, os=os, shutil=shutil, random=random, Path=Path, args=args, m=m,
                  HEAD_PARTS=("consequence",), TRAINER_DIR=root, OUT=out, RESUME_PATH=out / "resume.pt",
                  LOOP_SERVE_K=1, RUN_SETTINGS={}, USE_GUARDED=True, flips_dev=[1], head_dev=[1], head_dev_gate=[1],
                  HEAD_GATED=("in_meet_ours", "in_meet_theirs"), HEAD_GATE_REQUIRED=False, val=[1], fact_test=[],
                  BLUNDER_FILES=[], blunder_rows={}, HELD=set(), PLANNED_FAMILIES=set(), clash_probes=[1],
                  multifact_probes=[], eval_history=[], best_ckpt=None, best_legacy=None, opt=opt, sched=sched,
                  STREAM=types.SimpleNamespace(s={}), head_pools=[], loop_rng=random.Random(0), head_order=[],
                  head_next=0, fact_order=[], flip_order=[], base_total=2, total=2, extended=False, step=1, DEV="cpu",
                  set_eval_loop=lambda: None, sync_to_save_dir=lambda _: None,
                  sha256_of=lambda p: hashlib.sha256(p.read_bytes()).hexdigest(),
                  log=log, run_sealed_eval_and_report=lambda **kw: None)
        def evaluate(rows, name, list_on=True, return_preds=False, **kw):
            good = float(m.backbone.weight.item()) < 5
            res = {"action": {"top1": 1.0 if good else 0.0, "kl": 0.0 if good else 9.0}}
            preds = [{"row": {"rk": "pos"}, "hit": int(good), "blocked": [], "names": [], "pred": "wait"}]
            return (res, preds) if return_preds else res
        def eval_head(rows, name, only=None, event="eval_head"):
            # patch 0003: per checkpoint only the gated readouts (both are required for a head arm); the full pass on
            # the pick is a separate eval_head_full line
            good = float(m.consequence.weight.item()) > 0
            res = {k: {"balanced_acc": 1.0 if good else 0.0, "majority_baseline": 0.5,
                       "n": 20, "per_class": {"a": "10/10" if good else "0/10", "b": "10/10" if good else "0/10"}}
                   for k in ("in_meet_ours", "in_meet_theirs")}
            if only is None:
                res["out_us"] = {"balanced_acc": 0.5, "majority_baseline": 0.5, "n": 20, "per_class": {"a": "5/10", "b": "5/10"}}
            log(event=event, split=name, **res)
            return res
        def eval_flips(rows, name):
            score = 0.99 if float(m.backbone.weight.item()) < 5 else 0.1
            log(event="eval_flips", split=name, synthetic={"joint": score})
            return {}
        def probe_score(rows, name):
            if not rows:
                return None
            weight = float(m.backbone.weight.item())
            return {"score": 0.9 if weight < 0.5 else 0.6 if weight < 5 else 0.2}
        ns.update(evaluate=evaluate, eval_head=eval_head, eval_flips=eval_flips, probe_score=probe_score)
        exec(compile_nodes(functions), ns)
        if case in ("no_head_from_start", "head_added", "old_no_head_log", "old_no_head_unknown", "old_no_head_add"):
            args.head_dev = ""
            ns["head_dev"] = ns["head_dev_gate"] = []
        ns["HEAD_DEV_IDENTITY"] = ns["head_dev_identity"]()
        start = {"event": "start", "args": {"pick": "touchup", "steps": 2, "data": str(data), "head_dev": args.head_dev},
                 "head_dev": len(ns["head_dev"])}
        if case not in ("old_bool_same", "old_bool_inplace_no_digest", "old_bool_relative", "old_bool_later_digest"):
            start["head_dev_identity"] = ns["HEAD_DEV_IDENTITY"]
        if case == "old_bool_relative":
            start["args"]["data"] = "data"
        log(**start)
        log(event="flips", dev=len(ns["flips_dev"]))
        with torch.no_grad():
            m.backbone.weight.fill_(1)
            m.consequence.weight.fill_(-1 if case == "ineligible_fallback" else 1)
        exec(scheduled_code, ns)
        chosen_head = next((e for e in events if e["event"] == "eval_head"), None)
        chosen_pick = next(e for e in events if e["event"] == "select_score")
        assert ns["best_ckpt"]["step"] == 1
        assert chosen_pick["gate_head"] == (case != "ineligible_fallback")
        if case == "ineligible_fallback":
            with torch.no_grad():
                m.backbone.weight.fill_(0)
            ns["step"] = 2
            exec(scheduled_code, ns)
            assert ns["best_ckpt"]["step"] == 2 and not ns["best_ckpt"]["eligible"]
            assert json.loads((out / "best" / "best_meta.json").read_text())["eligible"] is False
            return
        weights = load_file(str(out / "best" / "model.safetensors"))
        assert weights and not any(k.split(".")[0] in ns["HEAD_PARTS"] for k in weights)
        assert json.loads((out / "best" / "config.json").read_text())["decision"]["head"] is False
        with torch.no_grad():
            m.consequence.weight.fill_(-1)
            m.backbone.weight.fill_(9)
        ns["step"] = 2
        exec(scheduled_code, ns)
        assert ns["best_ckpt"]["step"] == 1
        if case not in ("no_head_from_start", "head_added", "old_no_head_log", "old_no_head_unknown", "old_no_head_add"):
            assert [e for e in events if e["event"] == "eval_head"][-1] != chosen_head
            assert not [e for e in events if e["event"] == "select_score"][-1]["gate_head"]
        if case != "straight":
            ns["save_resume_state"](2, 2, False, [], 0, [], 0, [], 0, 0, ns["eval_history"], ns["best_ckpt"], None)
            rp = out / "resume.pt"
            if case.startswith("legacy"):
                ckpt = torch.load(str(rp), map_location="cpu", weights_only=False)
                ckpt["best_ckpt"].pop("head_results")
                ckpt["best_ckpt"].pop("head_split", None)
                ckpt.pop("head_gate_required", None)
                if case not in ("legacy_wrong_attempt", "legacy_wrong_summary", "legacy_gate_mismatch"):
                    ckpt.pop("selection_settings", None)
                ckpt.pop("best_sha256", None)
                torch.save(ckpt, str(rp))
                log(event="final", picked_step=1)
                bad_head = [e for e in events if e["event"] == "eval_head"][-1]
                log(**bad_head)
                log(**chosen_pick)
            if case in ("old_no_head_log", "old_no_head_unknown", "old_no_head_add"):
                ckpt = torch.load(str(rp), map_location="cpu", weights_only=False)
                ckpt.pop("selection_settings")
                ckpt["best_ckpt"].pop("head_split", None)
                ckpt["best_ckpt"].pop("head_results", None)
                torch.save(ckpt, str(rp))
                if case == "old_no_head_unknown":
                    (out / "log.jsonl").unlink()
            if case in ("old_bool_same", "old_bool_other", "old_bool_no_log", "old_bool_logged_digest", "old_bool_relative", "old_bool_inplace_no_digest", "old_bool_digest_same", "old_bool_later_digest"):
                ckpt = torch.load(str(rp), map_location="cpu", weights_only=False)
                ckpt["selection_settings"].pop("head_dev_identity", None)
                torch.save(ckpt, str(rp))
                if case == "old_bool_no_log":
                    (out / "log.jsonl").unlink()
            if case == "legacy_gate_mismatch":
                ckpt = torch.load(str(rp), map_location="cpu", weights_only=False)
                ckpt["best_ckpt"]["gate_head"] = False
                torch.save(ckpt, str(rp))
            if case == "legacy_wrong_summary":
                altered = json.loads(json.dumps(chosen_head))
                altered["in_meet_ours"]["balanced_acc"] = 0.95
                altered["in_meet_ours"]["per_class"]["a"] = "9/10"
                (out / "log.jsonl").write_text("\n".join(json.dumps(e) for e in events[:2] + [altered, chosen_pick]) + "\n", encoding="utf8")
            if case == "legacy_wrong_attempt":
                bad_head = [e for e in events if e["event"] == "eval_head"][-1]
                (out / "log.jsonl").write_text("\n".join(json.dumps(e) for e in events[:2] + [bad_head, chosen_pick]) + "\n", encoding="utf8")
            if case == "empty_record":
                ckpt = torch.load(str(rp), map_location="cpu", weights_only=False)
                ckpt["best_ckpt"]["head_results"] = {}
                torch.save(ckpt, str(rp))
                args.head_dev = ""
                ns["head_dev"] = []
            if case == "legacy_no_log":
                (out / "log.jsonl").unlink()
                args.head_dev = ""
                ns["head_dev"] = []
            if case == "bad_weights":
                changed = load_file(str(out / "best" / "model.safetensors"))
                changed["backbone.weight"].fill_(9)
                save_file(changed, str(out / "best" / "model.safetensors"))
            if case == "missing":
                (out / "best" / "model.safetensors").unlink()
            if case == "mismatch":
                p = out / "best" / "best_meta.json"
                meta = json.loads(p.read_text(encoding="utf8"))
                meta["step"] = 2
                p.write_text(json.dumps(meta), encoding="utf8")
            if case == "no_meta":
                (out / "best" / "best_meta.json").unlink()
            if case in ("no_head_dev", "legacy_no_head_dev", "ungraded_later", "ungraded_empty"):
                args.head_dev = "head-val" if case == "ungraded_empty" else ""
                ns["head_dev"] = []
            if case in ("pick_changed", "legacy_pick_changed"):
                args.pick = "part2"
            if case == "guard_changed":
                ns["USE_GUARDED"] = False
            if case in ("head_added", "old_no_head_add"):
                args.head_dev = "head-val"
                ns["head_dev"] = [1]
            if case == "different_split_same_content":
                shutil.copyfile(data / "head-val.jsonl", data / "easier-head-val.jsonl")
            if case in ("different_split", "different_split_same_content", "old_bool_other"):
                args.head_dev = "easier-head-val"
            if case in ("changed_split_content", "old_bool_logged_digest", "old_bool_inplace_no_digest"):
                (data / "head-val.jsonl").write_text('{"row": 3}\n', encoding="utf8")
            if case in ("different_split", "different_split_same_content", "old_bool_other", "old_bool_no_log", "changed_split_content", "old_bool_logged_digest", "old_bool_relative", "old_bool_inplace_no_digest", "old_bool_same"):
                with torch.no_grad():
                    m.backbone.weight.fill_(42)
            if case == "old_bool_later_digest":
                (data / "head-val.jsonl").write_text('{"row": 3}\n', encoding="utf8")
                log(event="final", picked_step=1)
                later_start = dict(start, head_dev_identity=ns["head_dev_identity"]())
                log(**later_start)
                log(event="flips", dev=len(ns["flips_dev"]))
                later_pick = dict(chosen_pick, gate_head=False, eligible=False)
                log(**later_pick)
            ns["HEAD_DEV_IDENTITY"] = ns["head_dev_identity"]()
            legacy_block = case in ("legacy", "legacy_no_head_dev", "legacy_no_log", "legacy_pick_changed") or case.startswith("old_bool_")
            if legacy_block:
                with torch.no_grad():
                    m.backbone.weight.fill_(42)
            ns["resume_file"] = rp
            if case in ("missing", "mismatch", "no_meta", "bad_weights", "legacy_no_log", "empty_record", "legacy_wrong_attempt", "legacy_wrong_summary", "legacy_gate_mismatch", "pick_changed", "guard_changed", "head_added", "no_head_dev", "legacy_no_head_dev", "ungraded_later", "ungraded_empty", "old_no_head_unknown", "old_no_head_add", "legacy_pick_changed", "different_split", "old_bool_other", "old_bool_no_log", "changed_split_content", "different_split_same_content", "old_bool_logged_digest", "old_bool_relative", "old_bool_inplace_no_digest", "old_bool_same", "legacy", "old_bool_digest_same", "old_bool_later_digest"):
                try:
                    exec(resume_code, ns)
                except (RuntimeError, FileNotFoundError) as e:
                    assert any(word in str(e).lower() for word in ("best", "head results", "selection", "head-dev", "head gate"))
                    if legacy_block:
                        assert "fresh" in str(e).lower() and float(m.backbone.weight.item()) == 42
                    if case in ("different_split", "different_split_same_content", "old_bool_other", "old_bool_no_log", "changed_split_content", "old_bool_logged_digest", "old_bool_relative", "old_bool_inplace_no_digest", "old_bool_same", "legacy", "old_bool_digest_same", "old_bool_later_digest"):
                        assert float(m.backbone.weight.item()) == 42
                    return
                raise AssertionError("resume accepted missing or mismatched best checkpoint")
            exec(resume_code, ns)
            if case in ("ungraded_later", "ungraded_empty", "no_head_from_start", "old_no_head_log"):
                with torch.no_grad():
                    m.backbone.weight.fill_(0)
                ns["step"] = 3
                exec(scheduled_code, ns)
                latest = [e for e in events if e["event"] == "select_score"][-1]
                assert latest["score"] > chosen_pick["score"]
                if case in ("no_head_from_start", "old_no_head_log"):
                    assert latest["eligible"] and ns["best_ckpt"]["step"] == 3
                    return
                assert not latest["eligible"] and ns["best_ckpt"]["step"] == 1
            if case == "final_missing":
                (out / "best" / "model.safetensors").unlink()
                try:
                    exec(final_code, ns)
                except RuntimeError as e:
                    assert "best" in str(e).lower()
                    return
                raise AssertionError("final reload accepted missing best checkpoint")
        events.clear()
        exec(final_code, ns)
        assert [e for e in events if e["event"] == "eval_flips"][-1]["synthetic"]["joint"] == 0.99
        assert next(e for e in events if e["event"] == "eval_head") == chosen_head
        assert next(e for e in events if e["event"] == "select_score") == chosen_pick
        assert ns["final_res"]["pick"]["step"] == 1
        assert ns["final_res"]["action"] == {"top1": 1.0, "kl": 0.0}
        # patch 0003: the head saved at the picked step is reloaded for one full head-val pass after `final`
        full = [e for e in events if e["event"] == "eval_head_full"]
        if ns["head_dev"]:
            assert len(full) == 1 and "out_us" in full[0] and full[0]["in_meet_ours"]["balanced_acc"] == 1.0
            assert float(m.consequence.weight.item()) == 1
        else:
            assert not full
            assert float(m.consequence.weight.item()) == -1


failures = []
for case in ("straight", "resumed", "legacy", "missing", "mismatch", "no_meta", "bad_weights", "final_missing", "no_head_dev", "legacy_no_head_dev", "legacy_no_log", "empty_record", "legacy_wrong_attempt", "ungraded_later", "ungraded_empty", "no_head_from_start", "legacy_wrong_summary", "legacy_gate_mismatch", "pick_changed", "guard_changed", "head_added", "old_no_head_log", "old_no_head_unknown", "ineligible_fallback", "old_no_head_add", "legacy_pick_changed", "different_split", "changed_split_content", "old_bool_same", "old_bool_other", "old_bool_no_log", "different_split_same_content", "old_bool_logged_digest", "old_bool_relative", "old_bool_inplace_no_digest", "old_bool_digest_same", "old_bool_later_digest"):
    try:
        run(case)
        print(f"ok {case}")
    except Exception as e:
        failures.append(case)
        print(f"FAIL {case}: {type(e).__name__}: {e}")
if failures:
    raise SystemExit(1)
