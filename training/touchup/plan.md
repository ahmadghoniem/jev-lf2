# Investigation plan (draft by Claude, 12-13; Neon reviews before any worker starts)

Goal: find what made the 12-12 model lose about 259 HP a game where the 12-05 one won about 132, with each cause
measured in the saved games, then lay out the touch-up for the owner to rule on. Observe only: no code, data or
training changes. The owner's words are in `README.md`; what is already verified is in `findings.md`.

## What we can and cannot separate with the games we have
| Arm | Model | Harness |
|---|---|---|
| baseline (25) | 12-05 | `d163912` |
| step 160 (40), step 40 (6) | 12-12 | 12-12 `main` |
| old-exec (9) | 12-12 step 160 | 12-12 `main` minus the seven 12-12 executor commits |

Model and harness changed together, so a difference between baseline and step 160 is either. Separating them takes
one of: (a) per-mechanism counts that only one side can cause (F1, F2 below are of this kind: the code path that
drops answers did not exist on `d163912`); (b) replaying the saved asks through the other model offline (CPU, no
game: `scripts/replay-asks.mjs` rebuilds an ask from the logged arena and asks a model again); (c) new cross games
(12-05 model on today's harness), which need the laptop and the owner's go.

## Hypotheses, each with its check
| # | Hypothesis | Changes behind it | Check | Status |
|---|---|---|---|---|
| H1 | The block reflex blocks into a nearly broken guard, and the chain after the break costs the HP | `142c3d6` (12-10) | F1 numbers; per move: HP lost in 30 ticks after a guard-breaking block vs the same move unblocked (older runs before 12-10 hold unblocked cases) | F1 verified; per-move count open |
| H2 | The model's answer is dropped after every reflex or hit, so the fighter stands idle | `08afc6d`, `f9e748e` (12-06), `7dd30eb` (12-11) | F2 numbers; per reflex end: what the pending answer was, its age, whether the old rule would have used it | F2 verified; per-event replay open |
| H3 | Training pushed block up and attacks down: no attack rows, 28% of pairs about block | data-t8 recipe | per pair family: how often block is the raised option; replay step 160 vs baseline on the same saved asks | open |
| H4 | Attacks now miss because the executor no longer walks in, lines up or holds an attack until in reach | `f9e748e` C2 (12-06), `3d28564` (12-08), `7dd30eb` (12-11), the 12-12 removals | per attack pick: distance and line gap at the press, did it touch; baseline vs step 160 vs old-exec | attack hit rate verified (F3); cause open |
| H5 | The menu and state text drifted, so the model reads asks unlike its training | renames `4e01707`, text cuts `3c5e8da`, `66813de`, raw fall `df4ad87`, hides | diff one fixture's ask on `d163912` vs `main`; data-t8 rows rendered by today's code (they should match) | open |
| H6 | The checkpoint pick was wrong: step 160 against step 40 and step 0 | eval rules, regrade | eval log per step (`train/models/t8-eval160-bf16/log.jsonl` has every eval) | open |
| H7 | The lessons we taught did not get in, or got in too strongly | pair families, Fact School | per family at step 0/40/160 (eval log); in games, per lesson, the moments it covers and what was picked (e.g. a ball meeting our ball: piercing vs normal; a special short of MP) | open |
| H8 | The baseline's extra training (1,513 attack rows, 88,570 head rows, 600 steps at lr 8e-6) kept it steadier | recipe | compare eval curves of both runs on the shared probes | open |

## Tracks and who does them
- Claude and Neon: H1, H2, H4 (harness), checking every worker claim against the logs before it reaches the owner.
- Workers (Capy threads): one hypothesis each, H3 to H8, plus the per-move and per-event counts for H1 and H2.
  Each worker gets: the public repo at a pinned commit, the game logs it needs (gzip, about 0.6 MB a game), this
  plan, `findings.md`, and a token cap. It returns numbers with checks in a fixed table, never prose verdicts.
- Models: Codex-seat models (`openai/gpt-6.x` via the owner's Codex plan, no Capy credits) first;
  `deepseek/deepseek-v4.1-flash-1017` on Capy credits capped at $8; Weave's `auto` if connected as a custom endpoint.

## Output
- `findings.md` grows one verified finding at a time.
- The canvas board (Hypermark `lf2-regression.html`): the change timeline 12-05 → 12-12 coloured by status, and the
  executor's jobs then and now.
- For the owner to rule on: per executor job, keep it in the executor or give it to the model; the reflex rules; the
  pair family sizes and a small attack-row share; then the touch-up run.
