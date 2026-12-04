# The touch-up run (2026-12-02, updated 12-04 for lf2-s12 and lf2-s14)

The order of work, the recipe and the bar. The launcher `r4/colab_touchup.sh` and the trainer `r4/train_r4.py` hold
every flag; read them for numbers not given here. Founding intent (9e623e2a:281, 11-21): "it would make decisions on
its own, not that we would give it optimal answers". The owner, 12-02: "i don't want to train 4 models tbh iwant 2".

## 1. Decisions
| Decision | Source |
|---|---|
| Two arms from base vela3-fast: `plain` and `plain-head` (consequence head, training only, removed from the served model) | lf2-s11 D1/D2; lf2-s12 |
| The looped arm (`loop-head`) is on hold until a looped model passes the laptop's 100 ms p90 bar; if trained, one random K in {1,2,3} per step, served at K = 2 | lf2-s12 |
| 600 steps, batch 32, token budget 16,384, warmup 60, cosine 8e-6 (heads 2e-4) to a tenth, eval every 100, save every 100 with `resume.pt` on Drive (one folder per data build, so a new build never resumes or skips on an old one), checkpoint pick, no extension | lf2-s12; eval/save 100: the owner, 12-04 ("agreed", Neon's R12) |
| Good-move rows: attacks that dealt enemy HP themselves, nothing else; no push-down rows, no rule rows; 0.5 x Brier on good moments | owner 12-02 "Strict, attacks only"; lf2-s11 |
| Flips: the can't-work families only, 16 a step at 0.5; `downed_enemy_hittable` and `incoming_piercing_vs_our_normal` left out; per-family seeds | lf2-s12 |
| Fact School `0:20:0.40,350:10:0.10` in both arms, own denominator; dizzy, the hold, Louis's transform and Louis's armour are facts | lf2-s12; lf2-s14 D1 ("Teach it in Fact School") |
| Head: weight 1.0, 16 asks a step by kind `--head-mix 2,1,5,8` (meeting, observed block-hold, other logged contact, general) | lf2-s12 D5 (as built in 0b40e3e) |
| Where: Qualia H100 (or Colab), Drive for checkpoints; the smoke run decides `--checkpointing` | lf2-s12 |
| Menu text: repeated guard, clash and force-field prose trimmed, per-move numbers kept; `Compiled.max_len` 2,560 | lf2-s12 D3; lf2-s14 D2 |
| fix/open-21-25 (#21-25) merged before the data build, so this run trains on it | owner 12-04: "i want them merged and going into the next run" |
| Shown copy only; plain-shown (`r4/models/r8-plain-shown-bf16`) is the champion to beat | owner 12-02 |

Queued by the owner on the Round 3 review session (12-04), not yet built: the defensive-credit rows (R2, about 1,740 blocks, rolls, jump backs and waits that
avoided damage), less the ones the reflex would have blocked a tick later anyway; the clash and multi-fact probe files
passed to the launcher, so the checkpoint pick does not rest on val's 215 good-move rows.

Open: a data audit with Qualia's Lemma agent (R8). Research items R1-R12: `council-research.md`.

## 2. The bar (locked before the run)
Measured first, eval-only on the build's val: plain-shown and base vela3-fast.

Gates for either arm:
- Hard blunders (an unpaid special, Louis's transform at 150 HP or more, a block with a broken guard) under 1% over the
  asks that offer one, at least 300 such asks.
- Every can't-work family with at least 40 state-only dev pairs; in each, joint pass 0.70 or more and `top_ruled_out`
  0.08 or less; family mean 0.85 or more.
- The head (plain-head): balanced accuracy 0.90 or more held-in; on held-out groups at least 0.70 and 15 points over the
  majority class.

Scores (from ordinary picks, so plain-shown takes them too): the clash score (1 minus the verified failure rate on the
held-out clash asks) and the multi-fact score (the same on probes needing two or more facts). Checkpoint pick: their
equal mean, `val_pos` breaks ties. Against plain-shown: better on both, no drop over 2 points on supported unchanged
slices (movement, wait, defend). If both arms pass, the better mean goes on; if none passes, plain-shown stays and no
games are played.

Games: the chosen student against plain-shown, 40 pairs CRAZY, the second rep reversed. Promoted if the paired net HP's
lower 95% bound is above zero and it wins at least as many.

## 3. Order
1. Data `data-t4` from the merged code plus the queued R2 rows, one build (`rebuild-touchup.sh data-t4`). Owned by the
   Round 3 review session; not built on the laptop's CPU (the owner, 12-04). Its sealed digests count only after Neon's
   isolation check passes (lf2-s14), and it gets a fresh Colab/Drive run identity.
2. Package for Qualia: `qualia/build-context.sh data-t4`.
3. Smoke: `SMOKE=1` on both arms (save, resume, reload, no head in the served model, time and memory).
4. Lock (council go/no-go): both commits, data digest, the reference numbers.
5. The run, the offline verdict on val, the laptop speed check, the choice, the sealed holdout read once, the games.
