# Council lf2-r7 report: the round 7 design (C1-C14)

Seats: Seat A (GPT 6.2 Sol · high, codex) and Seat B (Gemini 4 Neon · high, agy). Three rounds, all seats answered
every round. Chair: Claude round 1 (`chair.md`), Capy rounds 2-3. Code frozen throughout; no games, no server, no edits.

## What the council settled (each becomes one Hydrogen job)
- **C1 late answers:** one invalidation counter stamped on every ask. It moves when a relevant threat enters or leaves,
  a wind-up or dizzy window starts, either fighter enters a down state, or a defensive reflex takes the keys. Checked
  with the 250 ms age before every dispatch route (immediate, kept setup, deferred/standing, landing); each route also
  checks its own physical prerequisites (reach, roll room, landing window). Round 3's snapshot exceptions and the dead
  `roll_away` exception go. No `offer()` rebuild at dispatch: it would drop a valid `land_roll` on frame 215
  (`policies.mjs:36`). Evidence: deferred/kept/landing routes bypass the checks today (`loop.mjs` 372-390, 483-529, 677-687).
- **C2 compound moves:** `rush_attack` goes; attacks no longer walk in (X or Z) inside `aimedAttack`; a separate
  `line_up` movement option does the lane alignment; the silent `run_attack`/`dash_attack` to `punch` rewrite goes;
  native motion stays (run, dash, leaps, held charges like fire_run and whirlwind_kick, the dizzy `grab` walk-in);
  an attack stays offered when contact is still possible through an interceptable object. Saved picks that relied on
  the removed approach drop in `export-r4.mjs` with a counted reason (B: about 80 of 1,513 data-t5 train rows).
  Justification is the owner's no-compound ruling plus hide-by-default, not engine legality (a 150-unit punch has a plan today).
- **C3 dizzy:** no rule and no verdict; print raw contact ticks next to `open_ticks`. Fix `fireTicks` (3-key specials
  are 2 ticks late, `options.mjs` ~621), never print `Infinity`, strip verdict clauses (`options.mjs` 249, 273, 277, 649).
- **C4 invisibility/clones:** waste graded only on completed casts with hit receipts (C12), counted by `report-run.mjs`;
  a hit before the clones spawn (frames 260-270, spawn at 271) is a physical `fail` in probes; descriptions state
  invisibility's invulnerability and MP-refill pause and the clones' 2 x 10 HP.
- **C5 wind-up:** no blanket rule; covered by C1, the `fireTicks` fix and C10; existing D9 trajectory grading stays.
- **C6 airborne enemy:** remove `in_the_air` from `unhittable` and the `antiAir` gate (`arena.mjs` 282, `actions.mjs`
  79, 485) so tiger_dash, dragon_punch and other short-startup anti-air can fire; state gets `height` and
  `lands_in_ticks`; danger entries get `side` and "chases" (`ballNow` ignores `steers`). No meet/miss verdict.
  Brief corrected: Dennis was airborne at the tick 50 ask (y = -3), landed at 51 and walked by the tick 57 cast.
- **C7 per-moment numbers:** one value where the path fixes it (weapon swing by mode, damage band at arrival distance,
  `flip_up` bodyless and crouch ticks); keep the qualifier for chasing balls and fan drift; the held-move MP rule
  becomes one standalone Fact School rule.
- **C8 descriptions:** intrinsic numbers move into the shared description (menu + `what_it_does`); a Fact School kind
  is retired only after its fact appears there; keep `lift_no_flip` and `louis_transform` (12-05 ruling).
- **C10:** `state.me.keys_in_ticks` replaces the instructions sentence; add `drinking` to `OPEN_STATES` (`arena.mjs:348`).
- **C11 paid-cancel:** a cancel needs a finite meeting at or before the incoming hit (`paid-cancel.mjs` ~284-299
  accepts `meetTick = Infinity` today; both seats reproduced it). The rest is D8 below.
- **C12 hit receipts:** patch `px.js` `IgUc` through `game-patch/px-patches.json`; drain into `ticks.jsonl` `hits`.
  Passive fields can't do it: `vrest = 0` projectiles never write `D3`, and Henry's arrow is deleted on the hit tick.
- **C13 probe score:** ungraded picks leave score and denominator; `ungraded_rate <= 0.15` enforced at selection
  (`build-probes-d9.mjs:1457`); an all-ungraded suite gets no score.
- **C14 reflexes:** only fix the projected-spawn `homes` flag (`reflex.mjs` ~188); a Dennis chasing ball no longer
  triggers a lane dodge.

Where the chair differs: the round-1 chair position put verdicts in C3 and C6 and called the C2 hide a legality
filter; both seats refuted all three with evidence and the chair accepts that.

**Flag for the training build (Seat A's round-3 audit, not yet checked by the chair):** of the 322 cancel options in
the 300 `flips-train-paid-cancel.jsonl` pairs, 285 had no finite meeting and 13 met late. If it holds, most of the
paid-cancel family was built on the C11 bug and must be rebuilt after the fix.

## For your decision

### D7: energy_shield wording (CLOSED: owner picked Seat B's wording, 12-06)
- A: "Casts a force field in front that reflects some balls and stops others. Its 40-damage knockdown hit can be blocked."
  "8 of 11" counts taught ball types, not how often each is met in play.
- B: "reflects most balls back, stops the rest, and hits anyone who walks into it (40, knocks down unblocked)"; 8 of 11
  taught balls are sent back (`interactions.mjs`).
- Both now agree on: "reflect" in the wording, a "stops" clause, the walk-in hit with its block qualifier, retire `shield_walk_in`.
### D8: paid-cancel waste (CLOSED: owner picked Seat A's cost comparison, 12-06)
- Both: finite meeting at or before the incoming hit.
- B: fixed `mp < 500 - max(25, mpRegenPerSecond)`; a block is free only when `hp > max(20, 4 x chip)`.
- A: wasteful only if a proven defence leaves >= HP, guard intact for known follow-ups, and strictly more MP at contact
  (refill counted, capped at 500); otherwise ungraded. On the 300 train pairs the two differ on 2 rows (Rudolf-John
  `09-13-14` ticks 1005, 1019: 493/488 MP, lane dodge available, star costs 15, refill to contact 10-12).

## Parking lot
- New reflex routes (field lane, steering fire run): parked until log evidence shows they would have saved hits.
- Kaggle question, new games: out of scope.
- Seen in round 3, not debated: `build-probes-d9.mjs:624` uses `hitTicks = 29` instead of `bodyTicks = 6` for Woody's
  `teleport_to_enemy` (Seat B).

## Missing or failed seats
None. Both seats answered all three rounds.
