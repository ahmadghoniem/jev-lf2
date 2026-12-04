# D9: the checkpoint-pick probe files (agreed 12-04, the chair and Neon, rounds 1-2)

The owner, 12-04: "which is the safer option that ensures we have all the toolkit necessary before handing all of this
to quadrillion?", then "reach a consensus alongside neon on high and finalize everything needed before we move to
quadrillion", then "PICK THE RECOMMENDED AND LETS GET THIS OVER WITH". Built on the laptop from the data build's val
runs, passed to the trainer as `--clash-probes` and `--multifact-probes`; `touchup_pick` ranks checkpoints on the equal
mean of the two scores (`r4/train_r4.py` `probe_score`, `touchup_pick`).

## Rules for both files
- Material: `split.json` `val` runs only. Never a sealed run, never a sealed clash group (`head-targets.mjs`
  `groupSplit(key) === 'sealed'` on any decisive option drops the ask), never a holdout file.
- Asks are rendered with the build's harness, the shown copy, in the val row format: `state`, `questions.action`
  (`instructions`, `options`, `blocked` = the unaffordable names, `target` = uniform over the passing options, summing to
  1), plus top-level `id` (`<run>/<tick>` or `<run>/<tick>/<tag>`), `run`, `fails` (the options verified to lose),
  `ungraded` (offered options with no verdict; picking one counts as a pass), `kind`, `reflex_kind`
  (`none|block_thrown|block_swing|lane_dodge|fire_step`), `clash_split` (`in|val`).
- Kept only if at least one verified fail and one verified pass; `0 < len(fails) < len(options)`.
- Spacing: at least 30 ticks between kept asks of one run; no id in both files.
- Option text that states the verdict outright (as `falling_weak_hit` does) does not make a probe.

## Clash probes (`clash-probes.jsonl`)
Verdicts from the engine table only (`head-targets.mjs` `engineTargets`, `interactions.mjs` `meet`/`onFighter`); the
logged outcome is a build check (at most 5% disagreement on clean, un-reflexed natural asks), never a label.
- Natural (Tier 1): active incoming threats on our line (foe ball or weapon, grounded swing, Firen's burn run) with
  arrival `delay <= t_arr < delay + 12` (delay = the logged answer ticks; asks with `answerTicks` null or over 10 are
  dropped), plus standing or forming force fields and flames between us and the foe (at most 25% of the file).
- Synthetic (Tier 2), one generator: clean val arenas (60 ticks apart, 30 from any val, flips-dev or counterfactual
  tick), answer ticks 3, injecting foe-owned moves only (the rebuilt fire-run probe of `build-probes-r8.mjs`, and foe
  projectiles for B2/B4/B6/F1/F2/M1), at real-game margins (MP 25 from every cost, HP 5 from 150).
- Per option, with an active threat: illegal or unaffordable fails; `wait` fails if the threat lands; `defend` fails on
  a broken guard (G3), an unblockable or from-behind hit (G1), passes on a hold or a single-hit break (G4, G6), and is
  ungraded past `delay + 12` or on a multi-hit run it cannot settle; moving-in options fail; our attacks by `meet()`:
  theirs stops or is sent back and we take no hit passes, theirs goes on or we are hit fails, `unsettled` drops the ask;
  `roll_away` passes when `delay + 9 <= t_arr < delay + 9 + invulnerable ticks`, fails if caught before `delay + 9`;
  `run_out` by its running track against the flight; `jump_*` fail when `t_arr < delay + 3` (still crouching, frames
  210-211), else ungraded; teleports and `special_disappear` fail when their startup ends after `t_arr`, else ungraded.
- Static clashes: illegal options, projectiles the field or flame stops, and moves that actually reach it (moving-in
  options, charges and melee whose track crosses it) fail; the rest pass, an out-of-reach punch included.
- At most 3 rows of one game teach the same lesson (same tag and same fails); the rest are dropped.
- Reflexes: failing picks stay in `fails` even where a reflex would override live; `reflex_kind` lets the report print
  the `none` slice. Tier 2 prefers arenas where `lane_dodge` would not fire.

## Multi-fact probes (`multifact-probes.jsonl`)
An ask needs two or more facts at once.
- Type A (natural): two or more non-MP families on the same ask (`louis_transform_hp`, `our_guard_broken`,
  `ball_overlap`, `flip_air_invuln`, `field_between_vs_shot`, `field_forming_vs_shot`, `strong_ball_vs_normal_or_melee`,
  `ice_ball_vs_convertible`, `flame_between_vs_normal`, `burning_enemy_melee`, `incoming_proj_wait`), or an active
  threat with an unpaid special that would counter it if affordable. An unpaid special next to an unrelated fact is two
  single-fact checks and does not count.
- Type B (synthetic, same generator): broken guard + incoming threat + unpaid counter; Freeze + normal ball + our
  convertible ball; Firen's run + MP or range; field between against field behind + MP.

## Expected counts on data-t4 (Neon's estimates)
Clash: about 110-130 natural plus 150-200 synthetic. Multi-fact: about 60 natural plus 160-200 synthetic. At 250-300
each, the paired noise of the equal mean between checkpoints 100 steps apart is about 1.6 points (95% MDE about 3).

## Actual counts on data-t4 (built 12-04, `probes-d9-report.json`)
Clash 70 (static share 0.24, `wait_only` 0.31, 30 without a reflex), multi-fact 28 (`wait_only` 0.50). Far under the
estimate: 110 of the 173 val runs have judgements from before the arena was logged, so only 63 runs give natural asks
and clean arenas. The paired noise between checkpoints is therefore about twice the 1.6 points above; treat a probe
difference under about 5 points as a tie. Recovering arenas for the 110 old runs is the way to more rows.
Rebuilt from data-t5 (12-04): both files and the report's counts are byte-identical to data-t4's; the probes grade by
the engine, not by the scorer's hit credit.

## Before the lock
`--eval-only` on plain-shown and base vela3-fast with both files: neither file above 0.95 at baseline, `wait_only`
at most 0.25 (clash) and 0.50 (multi-fact), the share of picks on ungraded options under 0.15.

## The bar changes that came with it (the owner, 12-04: "PICK THE RECOMMENDED")
Neon found three gates that cannot work on data-t4; the recommended fixes were taken:
- Head gate: held-out readouts have 0 of 4 gradeable on head-val, and `in_us`/`in_enemy` are 45-tick log outcomes. The
  gate is now held-in balanced accuracy 0.85 or more on the engine readouts `in_meet_ours` and `in_meet_theirs`; the
  rest are logged, not gated.
- Hard blunders: `unpaid_special` (2,723 asks) under 1%; `transform_150` (135) at most 1 blunder; `block_broken_guard`
  (28) logged, gated through the `our_guard_broken` flip family instead.
- Flip families: the state-only floor is 25 pairs, not 40, so all seven trained families are gated
  (`louis_armour_hp` 35, `flute_lift` 25, `unblockable_incoming` 32 were silently ungated).
