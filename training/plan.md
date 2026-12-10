# The touch-up run (2026-12-02, updated 12-04 for lf2-s12 and lf2-s14)

The order of work, the recipe and the bar. The launcher `train/run.sh` and the trainer `train/train.py` hold
every flag; read them for numbers not given here. Founding intent (9e623e2a:281, 11-21): "it would make decisions on
its own, not that we would give it optimal answers". The owner, 12-02: "i don't want to train 4 models tbh iwant 2".

## 1. Decisions
| Decision | Source |
|---|---|
| Two arms from base vela3-fast: `plain` and `plain-head` (consequence head, training only, removed from the served model). **12-05: the head is dropped for good** (the owner: "i'd remove it and we can work out the next training run with no nudging"; "in essence i won't be training a with head variant again"); the next run is one no-head model, compared only offline or against plain-shown | lf2-s11 D1/D2; lf2-s12; owner 12-05 |
| The looped arm (`loop-head`): one random K in {1,2,3} per step (the trainer's draw, `train/train.py:316`), served at K = 2. The laptop's 100 ms p90 bar is dropped (the owner, 12-05: "variance does occur according to what's running on the gpu ... i'd drop this rule") | lf2-s12; owner 12-05 |
| 600 steps, batch 32, token budget 16,384, warmup 60, cosine 8e-6 (heads 2e-4) to a tenth, eval every 100, save every 100 with `resume.pt` on Drive (one folder per data build, so a new build never resumes or skips on an old one), checkpoint pick, no extension | lf2-s12; eval/save 100: the owner, 12-04 ("agreed", Neon's R12) |
| Good-move rows: attacks that dealt enemy HP themselves, nothing else; no push-down rows, no rule rows; 0.5 x Brier on good moments | owner 12-02 "Strict, attacks only"; lf2-s11 |
| Flips: the can't-work families only, 16 a step at 0.5; `downed_enemy_hittable` and `incoming_piercing_vs_our_normal` left out; per-family seeds. 12-05 for the next build: `louis_armour_hp` and `sonata_lift` out (Fact School's `louis_transform` and `lift_no_flip` teach them; the owner: "i want that gone and only noted in the fact school"), `train/select_flips.py` | lf2-s12; owner 12-05 |
| Fact School `0:20:0.40,350:10:0.10` in both arms, own denominator; dizzy, the hold, Louis's transform and Louis's armour are facts | lf2-s12; lf2-s14 D1 ("Teach it in Fact School") |
| ~~Head: weight 1.0, 16 asks a step by kind `--head-mix 2,1,5,8`~~ dropped 12-05 (above); `run.sh` arms are `plain` and `loop` | lf2-s12 D5; owner 12-05 |
| Where: Qualia H100 (or Colab), Drive for checkpoints; the smoke run decides `--checkpointing` | lf2-s12 |
| Handoff (next run): Qualia clones a pinned commit of the public repo and gets one uploaded data archive; the sealed holdout never leaves this machine and is read once per locked model | lf2-r9; owner 12-09 |
| Menu text: repeated guard, clash and force-field prose trimmed, per-move numbers kept; `Compiled.max_len` 2,560 | lf2-s12 D3; lf2-s14 D2 |
| fix/open-21-25 (#21-25) merged before the data build, so this run trains on it | owner 12-04: "i want them merged and going into the next run" |
| Shown copy only; plain-shown was the champion to beat (deleted 12-10: trained for an older harness) | owner 12-02 |

The clash and multi-fact probe files are built on the laptop and passed to the launcher, so the checkpoint pick
does not rest on val's 215 good-move rows: recipe and the bar changes that came with it in `build-probes.mjs`'s header (agreed with
Neon 12-04; the owner: "PICK THE RECOMMENDED"). The defensive-credit rows (R2) are left out (`LEDGER.md` "The owner's
rulings").

Open: a data audit with Qualia's Lemma agent (R8). Research items R1-R12: `council-research.md`.

## 2. The bar (locked before the run)
Measured first, eval-only on the build's val: plain-shown and base vela3-fast.

Gates for either arm:
- Hard blunders: an unpaid special under 1% (2,723 asks on data-t4); Louis's transform at 150 HP or more at most once
  (135 asks); a block with a broken guard logged (28 asks), gated through the `our_guard_broken` flip family.
- Every can't-work family with at least 25 state-only dev pairs (all seven on data-t4); in each, joint pass 0.70 or
  more and `top_ruled_out` 0.08 or less; family mean 0.85 or more.
- ~~The head gate~~: gone with the head (12-05); the trainer refuses to resume a run that had it.

Scores (from ordinary picks, so plain-shown takes them too): the clash score (1 minus the verified failure rate on the
clash probes) and the multi-fact score (the same on probes needing two or more facts), both from `build-probes.mjs`. Checkpoint pick: their
equal mean, `val_pos` breaks ties. Against plain-shown: better on both, no drop over 2 points on supported unchanged
slices (movement, wait, defend). If both arms pass, the better mean goes on. ~~If none passes, plain-shown stays and no
games are played~~ (dropped by the owner, 12-05: "ignore that rule").

Games: the chosen student against plain-shown, 40 pairs CRAZY, one student served at a time (its 40 games, then the
other's; the owner, 12-05). Promoted if the paired net HP's
lower 95% bound is above zero and it wins at least as many.

## 3. Order
1. Data `data-t4` from the merged code, one build (`build-data.sh data-t4`): built on the laptop 12-04 (the owner:
   "go ahead on laptop"), harness 5e9e181, neon-plan cd2d4de, same split and row counts as data-t3. Its sealed digests
   count only after Neon's isolation check passes (lf2-s14), and it gets a fresh run identity.
   **Replaced by `data-t5` (12-04, `build-data.sh data-t5`)** after the hit-credit fix in `score.mjs` (LEDGER,
   "The outcome scorer's label"): same split, same games, flips and facts; 1,513 train rows instead of 1,926.
2. The checkpoint-pick probe files (D9) built from data-t5 val (byte-identical to data-t4's), then
   `qualia/build-context.sh data-t5` (Qualia's context bundle; removed 12-05 with the handover notes).
3. Smoke: `SMOKE=1` on both arms (save, resume, reload, no head in the served model, time and memory).
4. Lock (council go/no-go): both commits, data digest, the reference numbers.
5. The run, the offline verdict on val, the laptop speed check, the choice, the sealed holdout read once, the games.
