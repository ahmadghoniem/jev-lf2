# Two decision-model articles (read 2026-11-27) and what they mean for our student

Sources, both read in full with their images (the owner asked for the images too):
- Aman Arora, "Deep dive into CLEF with step by step walkthrough of its model architecture in PyTorch", 2026-11-25,
  https://amaarora.github.io/posts/2026-25-11-deepdive-into-clef.html. Cloudflare's open decision model `clef`
  (Qwen3.8-27B backbone) and `clef-flash` (Qwen3.5-9B), with the head's source code and tensor shapes.
- Tyrin-Ian Todd and Farouk Adeleke (Modaic), "Latency doesn't lie: Jev is (probably) Qwen3.5-35B-A3B!", 2026-11-24,
  https://www.modaic.dev/blog/latency-doesnt-lie. Jev is TypeSafe's System One model; our harness speaks its wire
  format (`jev-harness/src/drex/client.mjs`: `/v1/systemone`, derived from `@typesafe-ai/sdk` 0.6.0).

Our own model, for comparison (`LEDGER.md`): vela3-fast, UltraBERT-380M encoder, 24 layers (16 local with 128-token
windows, 8 global), input `[Q] instructions [O] option ... [SEP_SCHEMA] [SEG_user] state`, readout
`cosine(w_o(H[O_i]) + w_q(H[Q]), w_p(mean of H over the state)) / tau + MLP(H[O_i])`, plus the calc head (r6C, r7Y).

## What CLEF does (from the article's code and its figure 1)

1. **Input order: state first, then the questions and their options.** The backbone is causal, so the options are
   read with the whole state already seen. The article notes order matters for this reason, and sorts option keys
   alphabetically so the order is fixed.
2. **One backbone pass, then a head (`JointSchemaHead`), no generated tokens.** Deterministic, as ours.
3. **Each option is built from three things:** the mean of its own span's hidden states (not one marker token), the
   mean of its tokens' output embeddings (a "lexical" vector, what the words mean on their own), and its question.
4. **Evidence routing:** the option vectors attend over every token of the input (2 cross-attention layers, all 260
   token vectors projected to 1024), so each option gathers its own evidence. The state is never averaged into one
   vector.
5. **Joint fields:** each question's vector (with an attention summary of its options) goes through 4 decoder layers
   where the questions attend to each other and to the tokens again. Several questions are answered in one pass, each
   seeing the others' tentative answers.
6. **Scoring:** a lexical prior (the option's word vector against the question and the last token, scaled) plus a
   gated term: a scaled cosine of field and option and an MLP over `[u, v, u*v, |u-v|]` (InferSent pair features).
   In the example the MLP separates the right option by about 30 points where the plain cosine was nearly flat.
7. Training uses a Brier loss (calibration), not covered in the article.

## What the Modaic article says

- Jev is most likely a fine-tune of Qwen3.5-35B-A3B (a sparse MoE): its latency tracks Qwen's tokenizer better than
  its own reported token counts (9,984 prompts), and its prefill throughput sits just under a Qwen3.5-35B-A3B model on
  one B200. Jev 1.14's median latency rose from 77 to 155 ms with input size; p50-p99 stayed 47-58 ms apart.
- **elephant-1 (Baseten) is a dense Qwen3.5-9B** (the article's figure 7). That is our cloud teacher
  (`decision-models/baseten-elephant-9b-latest`, and `elephant-1` served on Colab).
- The Artificial Analysis Decision Index (its figure 2 image): Claude Haiku 5.5 (Max) 76, GPT-6 Luna (Max) 76, GPT-6
  Luna (Low) 69, Claude Haiku 5.5 (Low) 67, **Jev 1.14 66**, GPT-6 Luna (Decisions) 60. The score is accuracy less
  the Brier score of the chosen answer's probability: being confidently wrong costs.
- System One work is input-heavy: prefill is the cost, so ask length sets latency.

## What this could change for us (proposals for the council, none built)

1. **Our readout averages the whole state into one vector; CLEF never does.** `PLAN.md` ("Stop blurring the game
   state") flagged the same thing. Round 4's per-option lookup (r4B) bought nothing (`LEDGER.md`), but r4B was a much
   smaller thing: one 4-head attention from the `[O]` token over the state, added to the logit through a layer that
   starts near zero (`r4/models/r4B-bf16/vela3_encoder.py:60-71, 120-134`). In CLEF the routed option vectors are the
   scoring vectors, built from the option's whole span, over 2 layers, followed by 4 joint layers. So r4B's null
   result does not rule out the CLEF design. Cost: a few attention layers over about 1,000 tokens, small next to the
   380M encoder; measure on the laptop's RTX 4050 before training.
2. **Option vector from the whole option span plus a lexical prior,** not only the `[O]` token. Our option text
   carries the facts that matter (MP cost, class, reach); a span mean sees all of it.
3. **Pair features `[u, v, u*v, |u-v|]` in the scorer,** where ours has a cosine plus an MLP on the option alone.
   This is the part that lets an option and the state combine non-linearly (MP 165 against cost 200).
4. **State first.** Ours puts the state last; with 16 of 24 layers seeing only 128 tokens either side, an option at
   the top and a fact near the bottom meet only in the 8 global layers. In a bidirectional encoder order matters
   less than in CLEF's causal backbone, but the local windows make distance matter. Worth one A/B on the same data.
5. **Calibration.** Our harness acts on the model's probabilities, not just its top pick: the setup hold keeps an
   attack unless its probability is under half the new choice's (`CLOSE_CALL = 0.5`, `loop.mjs`). If r7Y's
   probabilities are not calibrated, that threshold means little. Check offline on the validation rows (Brier score
   and a reliability table), on an instabox, before tuning thresholds; consider a Brier term in training.
6. **Joint questions.** CLEF answers several questions in one pass. Our asks are built around one action question.
   Not a priority.

What it does not change: the cloud teacher stays elephant (a dense 9B, per the article; our groundhog comparison is
in `owner-feedback-round3.md`). Jev's identity matters only as background: we use its wire format, not its model.

## The proposals as before and after, on one ask (the owner asked for examples, 11-27)

One ask, cut short: Deep at 165 MP, Firen 210 away and charging in his fire run. Two of the options:
`[O] blast: MP cost 75. MP you have 165. ...` and `[O] punch: It hits 2 ticks after the keys. ...`. The state's
`doing: "attacking", move: "charge"` for Firen sits about 600 tokens after the options.

- **Evidence routing (proposal 1).** Before: the whole state (about 600 tokens) is averaged into one vector, so
  Firen's run is one six-hundredth of what both options are compared with, the same for both. After: each option
  looks over the state's tokens and takes most from the ones that matter to it. "blast" can weigh Firen's `charge`
  and his distance; "punch" his distance alone.
- **The option vector from its whole text (proposal 2).** Before: "blast" is the hidden vector at its single `[O]`
  token, which must carry "MP cost 75", "MP you have 165" and the class sentence on its own. After: the average over
  every token of the option's text, plus the average of the plain word meanings ("ball-breaker", "75"), which CLEF
  uses as a prior before any context.
- **A richer comparison (proposal 3).** Before: score = similarity(option, state average) / tau + a small network on
  the option alone, so that network never sees the state. After: that network gets the option vector u, the evidence
  vector v, u x v and |u - v|. That lets it learn an AND: "this option is a ball-breaker AND the enemy is in his fire
  run" scores high, where a single similarity number cannot say AND.
- **State first (proposal 4).** Before: `[Q] question [O] options ... [SEG_user] state`. After: state, then question
  and options. CLEF needs this because its model reads only backwards. Ours reads both ways, but in 16 of its 24 layers
  a token sees only 128 tokens either side. So it is the distance that matters, and an A/B on the same data is the only
  way to know. Expect little from this one alone.

## The probabilities, as the harness uses them today (the owner asked, 11-27)

- The student gives each option a probability (a softmax of its scores). Since round 4 it has been trained in three
  ways (`r4/train_r4.py` `question_loss`). It matches a target spread over the options (soft cross-entropy). On
  "unlike" rows it is pushed away from a move the fight's outcome scored as bad. On "pair" rows it ranks one option
  over another (the flipped facts). None of these asks the probabilities to mean "how often this pick is right".
- The harness uses them in one place beyond the top pick: the setup hold (`loop.mjs:94`, `CLOSE_CALL = 0.5`). An
  attack still being set up is kept when a new answer gives it at least half the new top choice's probability. The
  rest are only logged (`confidence`, `probabilities` on each judgement row).
- "Calibrated" means that when the model says 70%, its pick is right about 70% of the time. If r7Y says 90% when it is
  right 55% of the time, the 0.5 rule seldom keeps an attack; if its numbers are flat, the rule keeps nearly all.
  The check is `local-model-bench/scripts/calibration_check.py`: on held-out asks, it bins the top pick's
  probability and counts how often that pick is one of the row's good moves (the Brier score sums it up). It is not
  the Fact School pass or the good-move share, which say nothing about the probabilities.
- **Result, r7Y on the 2,699 held-out asks of `data-r6-calc` (11-27, `local-model-bench/results/calibration-r7Y-1127.txt`):**
  its confidence is close to honest. Said 0.36 → right 0.34; 0.45 → 0.40; 0.55 → 0.50; 0.65 → 0.62; 0.75 → 0.75;
  0.85 → 0.83; 0.94 → 0.88 (right = the top pick is one of the row's good moves, 57.1% overall). The Brier score of
  the top pick is 0.211. It is slightly overconfident in the middle, by 3-5 points. The second choice is at least
  half the top's in 1,025 of 2,699 asks (38%), so the setup hold's 0.5 rule keeps an attack against a real, frequent
  kind of close call. A Brier term in training is not urgent; re-check calibration for each new model.
