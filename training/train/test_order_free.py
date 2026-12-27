"""python -I train/test_order_free.py: the encoder reads the options in one canonical order (L18).

Order-free option reading was approved for the retrain (the owner 12-16, ledger L18;
`training/touchup/findings.md` F20: reversing the menu changed the top pick on 85 of 400 asks,
21.2%, though training already shuffles option order). The smallest fix that removes it is in
`vela3_encoder.DecisionEncoder.encode`: the options are laid down sorted by option name, so the
same ask with its options in another order produces the identical token sequence, every option is
read from the same position in the same shared context, and the pick cannot depend on the menu
order. `train.py` copies this file into every saved model, so the served forward pass is canonical
too and the server needs no change.

This test drives the real `encode` and the real scoring readout (`_logits` / `forward_recs`) with a
stubbed backbone (no GPU, no checkpoint, no download): a tiny random-weight head over a fake
tokenizer, and a `hidden` whose per-token output is a function of the token ids *and* the tokens
before it (a running context), as a real forward pass is. It asserts two orders of the same options
give the same token ids, the same option positions and the same scores within float tolerance -- and
that the same two orders laid down without the sort (the old behaviour) really would differ, so the
test cannot pass vacuously.
"""
import json
import sys
import types
from pathlib import Path

import torch
import torch.nn as nn

TRAIN_DIR = Path(__file__).resolve().parent
fails = []


def check(name, ok, detail=""):
    print(("ok   " if ok else "FAIL ") + name + (f"  ({detail})" if detail else ""))
    if not ok:
        fails.append(name)


# The real encoder imports `ub_d3_common.to_row` (it lives in the model folder, not here). Inject a
# faithful copy so the real `encode` runs unchanged: options keep the criteria's insertion order and
# render as "name: description" (or the bare name with no description), exactly as the real to_row.
ub = types.ModuleType("ub_d3_common")
NOUL_OPTIONS = {"no": "", "yes": ""}


def _text(x):
    return x if isinstance(x, str) else json.dumps(x, ensure_ascii=False, separators=(",", ":"))


def _options_of(q):
    if q["type"] == "noul":
        return dict(NOUL_OPTIONS)
    return {str(k): ("" if v is None else _text(v)) for k, v in q["criteria"].items()}


def _to_row(rid, state, q, gold=None, soft=None, weight=1.0):
    opts = _options_of(q)
    qq = dict(id="d3:" + q["type"], type="choice", over="user", text=_text(q.get("instructions", "")),
              question_paraphrases=[], options=opts, abstain=False, nodrop=True,
              gold=gold if gold is not None else next(iter(opts)))
    return dict(id=rid, parts=[dict(role="user", text=_text(state if state is not None else ""))], questions=[qq])


ub.to_row = _to_row
sys.modules["ub_d3_common"] = ub
sys.path.insert(0, str(TRAIN_DIR))
import vela3_encoder


class FakeTok:
    """A deterministic word-level tokenizer: every word maps to a stable id, so two encodings that
    differ only in option order produce different id sequences unless the read is canonical."""

    def __init__(self):
        self.bos_token_id, self.eos_token_id, self.pad_token_id = 1, 2, 0
        self._vocab = {}

    def _id(self, word):
        if word not in self._vocab:
            self._vocab[word] = 100 + len(self._vocab)
        return self._vocab[word]

    def __call__(self, s, add_special_tokens=False):
        return {"input_ids": [self._id(w) for w in str(s).split()] if s else []}


def build_model(h=8, proj_dim=4):
    """A DecisionEncoder with the real encode/_logits/forward_recs but a tiny random head and no
    backbone: `__new__` + `nn.Module.__init__` skips loading UltraBERT (no checkpoint, no download)."""
    m = vela3_encoder.DecisionEncoder.__new__(vela3_encoder.DecisionEncoder)
    nn.Module.__init__(m)
    torch.manual_seed(0)
    m.norm = nn.LayerNorm(h)
    m.w_o, m.w_q, m.w_p = nn.Linear(h, proj_dim), nn.Linear(h, proj_dim), nn.Linear(h, proj_dim)
    m.log_tau = nn.Parameter(torch.tensor(0.1))
    m.cls_mlp = nn.Sequential(nn.Linear(h, 2 * h), nn.ReLU(), nn.Dropout(0.0), nn.Linear(2 * h, 1))
    m.lookup = False
    m.last_lookup = None
    m.decision_cfg = {}
    m.tok = FakeTok()
    m.mk = {t: 10 + i for i, t in enumerate(vela3_encoder.MARKERS)}
    m.max_len = 4096
    m.budget = 1 << 20
    m.device = "cpu"
    return m


def hidden_context(self, x, msk, recs):
    """A masked-forward stand-in: each token's hidden state is a function of the token ids *and* the
    tokens before it (a running context), as a real forward pass is. Identical token sequences give
    identical hidden states; an option token at a different position, or after different options,
    gives a different hidden state -- exactly the order effect the canonical read removes."""
    h = 8
    ids = x.float()
    ctx = torch.cumsum(ids, dim=1) / torch.arange(1, x.size(1) + 1, dtype=torch.float32)
    ks = torch.arange(1, h + 1, dtype=torch.float32)
    return torch.sin(ids.unsqueeze(-1) * ks) + torch.cos(ctx.unsqueeze(-1) * (ks / 3.0))


def unsorted_ids(m, state, ask_, order):
    """The exact sequence `encode` builds, but with the options in the caller's order -- the old
    (pre-L18) behaviour, kept here only to show the two orders really do differ without the sort."""
    qq = _to_row("q", state, ask_)["questions"][0]
    st = _to_row("q", state, ask_)["parts"][0]["text"]
    ids = [m.tok.bos_token_id, m.mk["[Q]"]] + m._ids(qq["text"]); opt_pos = []
    for n in order:
        opt_pos.append(len(ids)); ids += [m.mk["[O]"]] + m._ids(vela3_encoder.opt_text(n, qq["options"][n]))
    ids.append(m.mk["[SEP_SCHEMA]"]); ps = len(ids)
    ids += [m.mk["[SEG_user]"]] + m._ids(st); pe = len(ids); ids.append(m.tok.eos_token_id)
    return dict(ids=ids, q_pos=1, opt_pos=opt_pos, names=list(order), pool=(ps, pe))


def opt_hidden(m, rec):
    x = torch.tensor(rec["ids"]).unsqueeze(0); msk = torch.ones_like(x)
    H = m.hidden(x, msk, [rec])[0]
    return torch.stack([H[p] for p in rec["opt_pos"]])


STATE = {"me": {"hp": "300 of 500", "mp": "150 of 500"}, "threats": [{"distance": 120, "name": "Davis"}]}
INSTR = "Choose what to do next in this fight."
# The same options in two different orders, with distinct names and descriptions.
OPTS = {
    "punch": "Punch from where you stand, reaching about 41.",
    "defend": "Block from the front.",
    "special_fire_ball": "MP cost 40. Attack from where you stand.",
}
ORDER_A = {"punch": OPTS["punch"], "defend": OPTS["defend"], "special_fire_ball": OPTS["special_fire_ball"]}
ORDER_B = {"special_fire_ball": OPTS["special_fire_ball"], "defend": OPTS["defend"], "punch": OPTS["punch"]}


def ask(order):
    return {"type": "choice", "instructions": INSTR, "criteria": dict(order)}


m = build_model()
m.hidden = types.MethodType(hidden_context, m)

# --- 1. the canonical read makes the two orders encode the same token sequence ------------------
recA = m.encode(STATE, ask(ORDER_A))
recB = m.encode(STATE, ask(ORDER_B))
check("two option orders encode to the same token ids (canonical read)", recA["ids"] == recB["ids"],
      f"{len(recA['ids'])} vs {len(recB['ids'])} tokens")
check("two option orders give the same option names, in the same order", recA["names"] == recB["names"],
      f"{recA['names']} vs {recB['names']}")
check("two option orders give the same option positions and state slice",
      recA["opt_pos"] == recB["opt_pos"] and recA["pool"] == recB["pool"],
      f"{recA['opt_pos']}/{recA['pool']} vs {recB['opt_pos']}/{recB['pool']}")
check("the canonical order is sorted by option name", recA["names"] == sorted(ORDER_A), f"{recA['names']}")

# --- 2. the two orders score the same (within float tolerance) -----------------------------------
pA = m.forward_recs([recA])[0]
pB = m.forward_recs([recB])[0]
sA = {n: float(v) for n, v in zip(recA["names"], pA)}
sB = {n: float(v) for n, v in zip(recB["names"], pB)}
close = set(sA) == set(sB) and torch.allclose(torch.tensor([sA[n] for n in sorted(sA)]),
                                              torch.tensor([sB[n] for n in sorted(sB)]), atol=1e-6, rtol=1e-6)
check("two option orders give the same per-option scores (float tolerance)", close,
      f"A={ {k: round(v, 6) for k, v in sA.items()} } B={ {k: round(v, 6) for k, v in sB.items()} }")
check("two option orders pick the same option", max(sA, key=sA.get) == max(sB, key=sB.get),
      f"{max(sA, key=sA.get)} vs {max(sB, key=sB.get)}")

# --- 3. the same two orders without the sort really do differ, so the test is not vacuous --------
rawA = unsorted_ids(m, STATE, ask(ORDER_A), list(ORDER_A))
rawB = unsorted_ids(m, STATE, ask(ORDER_B), list(ORDER_B))
check("without the canonical read the two orders encode differently (the leak is real)",
      rawA["ids"] != rawB["ids"], f"{rawA['ids']} vs {rawB['ids']}")
hA, hB = opt_hidden(m, rawA), opt_hidden(m, rawB)
check("without the canonical read the options sit in different contexts (different hidden states)",
      not torch.allclose(hA, hB, atol=1e-9), f"max|dH|={float((hA - hB).abs().max()):.4f}")
check("with the canonical read every option has the same hidden state in either order",
      torch.allclose(opt_hidden(m, recA), opt_hidden(m, recB), atol=1e-9))

# --- 4. the trainer's shuffle reaches the model (12-28; the sort had undone it from 12-19), evals and play stay sorted --
import random
names = list(ORDER_A); random.seed(7); random.shuffle(names)  # what items(train=True) does
shuffled_ask = {"type": "choice", "instructions": INSTR, "criteria": {n: OPTS[n] for n in names}}
shuffled = m.encode(STATE, shuffled_ask)
check("a shuffled option order encodes exactly like the sorted one in evals and play",
      shuffled["ids"] == recA["ids"] and shuffled["names"] == recA["names"], f"{shuffled['names']}")
trained = m.encode(STATE, shuffled_ask, sort_options=False)
check("training reads the options in the shuffled order", trained["names"] == names != recA["names"] and trained["ids"] != recA["ids"])
src = (TRAIN_DIR / "train.py").read_text(encoding="utf8")
check("train.py turns the sort off for training rows and pairs only", "sort_options=not train)" in src and "sort_options=not shuffle_opts)" in src)

# --- 5. one option, and a noul question, keep working --------------------------------------------
one = {"defend": OPTS["defend"]}
r1 = m.encode(STATE, {"type": "choice", "instructions": INSTR, "criteria": one})
check("a single option encodes to itself", r1["names"] == ["defend"], f"{r1['names']}")
rN = m.encode(STATE, {"type": "noul", "instructions": INSTR})
check("a noul question still offers yes and no", set(rN["names"]) == {"yes", "no"}, f"{rN['names']}")
ans, _ = m.predict(STATE, {"q": {"type": "noul", "instructions": INSTR}})
check("predict returns p(yes) for a noul question", ans["q"]["type"] == "noul" and 0.0 <= ans["q"]["noul"] <= 1.0,
      f"{ans['q']}")

print(f"\n{len(fails)} failed" if fails else "\nall ok")
sys.exit(1 if fails else 0)
