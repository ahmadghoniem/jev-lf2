# Investigation plan (draft by Claude, 12-13; Neon reviews before any worker starts)

Goal: find what made the 12-12 model lose about 259 HP a game where the 12-05 one won about 132, with each cause
measured in the saved games, then lay out the touch-up for the owner to rule on. Observe only: no code, data or
training changes. The owner's words are in `README.md`; what is already verified is in `findings.md`.

## What we can and cannot separate with the games we have
| Arm | Model | Harness |
|---|---|---|
| baseline (25) | 12-05 | `d163912` |
| step 160 (40), step 40 (6) | 12-12 | 12-12 `main` (`1cfaed5`; current `main` is `be24b8d`, after `9cb3bac` gust delay was reverted pending options) |
| old-exec (9) | 12-12 step 160 | 12-12 `main` minus the seven 12-12 executor commits |

Model and harness changed together, so a difference between baseline and step 160 is either. Separating them takes
one of: (a) per-mechanism counts that only one side can cause (F1, F2 in `findings.md` are of this kind: the code path
that drops answers did not exist on `d163912`); (b) replaying the saved asks through the other model offline (CPU, no
game: `scripts/replay-asks.mjs` rebuilds an ask from the logged arena and asks a model again); (c) new cross games
(12-05 model on today's harness), which need the laptop and the owner's go.

## Hypotheses, each with its check
| # | Hypothesis | Changes behind it | Check | Status |
|---|---|---|---|---|
| H1 | The block reflex blocks into a nearly broken guard, and the chain after the break costs the HP | `142c3d6` (12-10) | F1, F6, F8 numbers: per-move HP lost in 30 ticks after a guard-breaking block vs unblocked | F1, F6, F8 verified (per-hit break costs less than unblocked; rise is volley exposure + F2 idle) |
| H2 | The model's answer is dropped after every reflex or hit, so the fighter stands idle | `08afc6d`, `f9e748e` (12-06), `7dd30eb` (12-11) | F2 numbers; per reflex end: what the pending answer was, its age, whether the old rule would have used it | F2 verified (74% of idle HP while helpless; ~94 HP/game actionable bound); per-event replay open |
| H3 | Training pushed block up and attacks down: no attack rows, 28% of pairs about block | data-t8 recipe (`9b40db8`, `--skip-fight-rows`) | per pair family: how often block is the raised option; replay step 160 vs baseline on the same saved asks | F3 & F4 verified (45% defend, two-board contrast + no attack rows); per-family counts & replay open |
| H4 | Attacks now miss because the executor no longer walks in, lines up or holds an attack until in reach | `f9e748e` C2 (12-06), `3d28564` (12-08), `7dd30eb` (12-11), the 12-12 removals | per attack pick: distance and line gap at the press, did it touch; baseline vs step 160 vs old-exec | F3 hit rate & F5 (26.5% `new_answer` cancels) verified; distance/line cause open |
| H5 | The menu and state text drifted, so the model reads asks unlike its training | renames `4e01707`, text cuts `3c5e8da`, `66813de`, raw fall `df4ad87`, hides | diff one fixture's ask on `d163912` vs `main`; data-t8 rows rendered by today's code (they should match) | open |
| H6 | The checkpoint pick was wrong: step 160 against step 40 and step 0 | eval rules, regrade | eval log per step (`train/models/t8-eval160-bf16/log.jsonl` has every eval) | open |
| H7 | The lessons we taught did not get in, or got in too strongly | pair families, Fact School | per family at step 0/40/160 (eval log); in games, per lesson, the moments it covers and what was picked (e.g. a ball meeting our ball: piercing vs normal; a special short of MP) | open |
| H8 | The baseline's extra training (1,513 attack rows, 88,570 head rows, 600 steps at lr 8e-6) kept it steadier | recipe | compare eval curves of both runs on the shared probes | open |

## Open research and engine items for the touch-up (consolidated 12-13)
- **R3. Teaching `wait` and `defend` (facts vs rows):** the owner (12-03): "wait when the enemy is down ... and defend when the ball could be blocked ... follow best practices so we don't cloud the model judgment"; "i'm not sure if we should train the model the facts and let it work it out itself or we train it with labels and rows"; against teaching `close_in` when the enemy is down ("closing in to melee range which we don't excel at is not a good idea tbh"). Directly ties to H3 / F4.
- **R4. Looped student recipe:** random K in `{1, 2, 3}` per step (`training/train/train.py:319`) was chosen on cost over RELOAD's joint 1–4 loss (owner 12-03: "why not 1 to 4 like before?"). Open: whether random-K trains served K = 2 well, or whether plain matches loop (`findings.md` loop K test).
- **R7. Shared RNG stream across flip families:** `training/build-flips.mjs:54-58` shares one `rnd` stream, so changing one family's pool reshuffles the others (a 12-03 guard-broken edit swapped 801 of 2,187 other train pairs). A seed per family keeps samples stable across touch-up edits.
- **R10. Menu text length (252 -> 332 chars/option):** owner (12-03): "when did we agree on that? ... maybe i wasn't fully aware of the magnitute of the decision" (bulk-approved 12-02 `c20dcd73:21057` without length shown). Check alongside H5.
- **Ice sword barely swung (old open-issues #8):** Freeze v Louis `2026-11-25T23-31-40` swung the sword in 2 of 72 asks; data gap, covered by the 12-10 synthesis ruling (`rulings.md`).
- **Fire run counters still untested in scripted games (old open-issues #10):** Woody's jump-knee from above Firen's fire box and Freeze's ice column vs the fire run need scripted tests (`training/clashes/engine-proofs.md:138`).

## Tracks and who does them
- Claude and Neon: H1, H2, H4 (harness), checking every worker claim against the logs before it reaches the owner.
- Workers (Capy threads): one hypothesis each, H3 to H8, plus the per-move and per-event counts for H1 and H2.
  Each worker gets: the public repo at a pinned commit, the game logs it needs (gzip, about 0.6 MB a game), this
  plan, `findings.md`, and a token cap. It returns numbers with checks in a fixed table, never prose verdicts.
- Models: Codex-seat models (`openai/gpt-6.x` via the owner's Codex plan, no Capy credits) first;
  `deepseek/deepseek-v4.1-flash-1017` on Capy credits capped at $8; Weave's `auto` if connected as a custom endpoint.

## Output
- `findings.md` grows one verified finding at a time.
- The canvas board (Hypermark lf2-regression.html): the change timeline 12-05 → 12-12 coloured by status, and the
  executor's jobs then and now.
- For the owner to rule on: per executor job, keep it in the executor or give it to the model; the reflex rules; the
  pair family sizes and a small attack-row share; then the touch-up run.

## Waiting on the owner from Neon's 12-14 audits
- Questions that give the answer away (`findings.md` F16, Neon 3babcea1): cut the five hint sentences from the live
  menu; 6 or 8 options per Fact School question; self-describing move names; keep or drop the price and reach
  questions without their printed numbers; score scenario groups only on the move each tests.
- Early reflex reactions (Neon 05846e41): the 6-tick delay for every special projectile; the lane dodge's look-ahead
  before any projectile exists; Rudolf's stars and Henry's plain arrows; not for swing blocks (99% of close swings
  land within 6 ticks, so a delay there removes the block).
- Grounded Fact School rows for ally moves were not added: a state row must have an answer that changes with the state
  (12-11 council D4), and in 1v1 states the ally count is always 0. The 2 stateless rows stay.
- WeaverOS refused every request on 12-14 ("Weave credits are turned off for your organization").

## Done on 12-14 (owner's go, session ffb9f88e:3874)
- `dd38192` the reflex sees a foe gust from its 6th tick (option B not included); `c3fa77a` nor does the lane dodge
  foresee it from the caster's windup.
- `e34a8b7`, `5afd8e5`, `9c7b213` no accidental rolls (a block picked mid-run brakes first; a Defend+forward special
  with the enemy behind turns, then types one key per beat). Reviewed twice by Neon (8bd8b551).
- `3ad77ba`, `bddbbc1` the MP pair family: no ally-only move taught with no ally, no flute against one enemy, at most
  12 train / 4 dev pairs per special at selection; check-data.py fails such pairs. Approved by Neon (8bd8b551). Takes
  effect at the next data build (needs the owner's go).
- `dcd914e` Rudolf's transform only while a form is stored.
- `5e0fdad` a landing pick or `then_` link arriving after its window closed is dropped instead of idling the fighter.

## Waiting on the owner (12-14)
- Option B on every reflex (an answer asked after a threat appears takes the keys back): the owner is not sure.
- Neon's bridge for "answer too old" (keep the answer asked during the reflex, or the last non-special pick, until the
  next answer lands; conversation 70b53d36): not built.
- A block answer held back behind a lining-up special (the 10-tick setup hold): the owner wants alternatives.
- Landing picks expiring after 250 ms during a 21-tick jump; offering `land_*` during a jump attack (it cannot run).
- The false win: the game reader reads fighters after the match has left to the menu (Neon 70b53d36 question 3).
- The cheapest-ranged skip, the jump attacks in the reach family, the edge get-up balance: explained, not decided.
- Distance damage: current only (on `main`) or current plus the best band.

## Before the touch-up is designed (the owner, 12-13)
- Every finding gets a second opinion from Neon ("we would run every finding by neon at so we can see how it would do
  as a 2nd opinion, not now"), including the distance-damage wording (one number now, or the current band plus the best
  one) and the ally-only moves (shown, taught).
