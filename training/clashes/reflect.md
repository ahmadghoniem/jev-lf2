# Reflecting and deflecting moves, base fighters

**12-02:** this is an 11-26 investigation note kept as written. Current status lives in [open-issues.md](open-issues.md) (each issue's heading) and the rules in [engine-proofs.md](engine-proofs.md); the touch-up's changes are in `../touchup-plan.md` and `../housekeeping-1202.md`. The hold's rule rows are retired (the owner, 12-02: facts only).

**2026-11-26:** the rules with checks are in [engine-proofs.md](engine-proofs.md), and the owner's preference order
(a move that goes through the ball, else one that sends it back) with a per-fighter table is in
[feedback-1125.md](feedback-1125.md). Lines corrected against them are marked (corrected 11-26).

Scope: Davis, Henry, Woody, Firen, Freeze, Dennis, Deep, John, Rudolf, Louis.
Read-only research. Citations are file:line in the harness and game code.

## Mechanics (verified)

- Ball states: 3000 normal, 3006 piercing, 3005 breaker.
- Rebound: a fighter kind-0 box hitting a 3000 ball sends it to frame 30. Frame 31 spawns a copy facing back (px.js ~907780-907809).
- Rebound spawn at frame 31 was checked per ball object in `jev-harness/build/<fighter>_ball.json` and `*_chase.json`:
  - Rebounds: davis_ball (207), dennis_ball (205), dennis_chase (215), firen_ball (210), freeze_ball (209), jack_ball (216), john_ball (200), woody_ball (206).
  - Does not rebound: deep_ball (203), firen_flame (211), freeze_column (212), henry_arrow1 (201), henry_arrow2 (208), henry_wind (204), john_biscuit (214), rudolf_weapon (202), weapon7 (213).
  - deep_ball (203) has state 3000 but no frame 31 spawn was found. Deep's reflect status stays unverified (see Gaps).
- Fire balls (effect 2/20) destroy a ball instead of reflecting it (firen_flame, state 18).
- Effect 4 kind-0 boxes cannot hit fighters (px.js ~893563 skip list). They affect balls only.
- Kind 9 force field (John) sends every ball but a 3005 to frame 30, and a 3005 to frame 40. What comes back follows the ball's frame 31: normal balls come back, **Deep's ball and Henry's super arrow vanish**, John's biscuit comes back; a flying arrow or star is knocked out of the air (engine-proofs F1, F2, W5). (corrected 11-26)
- Freeze's melee converts base balls to ice (209) before rebound (px.js ~907809, attacker id 8). Balls with ids 200, 203, 205, 206, 207, 215, 216 cannot hit freeze_ball (209) except with kind 9 (px.js ~893359).

## The hand-spin move

- Name: Woody `cleg`, input Da, MP 50, startup 3, reach 177, 3 hits, damage 20 (`build/_profiles.json`, woody).
- Reflects: normal balls (state 3000) only, not piercing (3006) or breaker (3005).
- Mechanism: effect-0 and effect-4 kind-0 boxes on frames 262-268 (`LF2-Remastered(The Game)/resources/app/_res_data/woody-r.txt:1376-1400`).
- Sprite check: pic 160-162 on sheet woody-r_2 at y 540, so it is the cleg sprite.

## Per-fighter reflect and deflect moves

Columns: input, MP, startup (ticks), reach, hits. Reflect classes are for normal balls unless noted. Only the Woody row is verified move-by-move in this pass.

| Fighter | Move | Input | MP | Startup | Reach | Hits | Reflects |
|---|---|---|---|---|---|---|---|
| Davis | singlong | Ua | 225 | 1 | 116 | 1 | not verified here |
| Davis | many_punch | Da | 75 | 1 | 147 | 4 | not verified here |
| Henry | none found reflecting | | | | | | none; arrows (201, 208) and wind (204) do not rebound |
| Woody | cleg | Da | 50 | 3 | 177 | 3 | normal (3000) only |
| Woody | fly_crash | Fj | 200 | 4 | 272 | 1 | not verified here |
| Firen | none found reflecting | | | | | | fire balls are destroyed, not reflected |
| Freeze | ice conversion (ball1, Fa) | Fa | 100 | | | | turns John's, Deep's, Dennis's, Woody's, Davis's and Jack's balls to ice, which fly back at their thrower, and flies on itself (engine-proofs B6; corrected 11-26) |
| Dennis | many_foot | Da | 75 | 1 | 84 | 4 | not verified here |
| Dennis | c_foot | Fj | 75 | 2 | 263 | 4 | not verified here |
| Deep | jump_sword_Da | Da | 75 | 1 | 79 | 1 | unverified (no kind-0 box in entry chain, entry 266) |
| Deep | dash_sword | Fj | 150 | 2 | 315 | 1 | not verified here |
| John | force_field | Fj | 100 | 2 | 57 | 2 | normal balls and the biscuit come back; Deep's ball, the super arrow and ball-breakers vanish; arrows and stars fall (corrected 11-26) |
| Rudolf | jump_sword | Fj | 0 | 4 | 163 | 1 | not verified here |
| Louis | 1000foot | Fj | 50 | 3 | 347 | 5 | not verified here |

Source for MP, startup, reach and hits: `jev-harness/build/_profiles.json`.

## Bot offering

- `jev-harness/src/state/options.mjs`: melee shortlist 334-335; `moveFacts` 722-752; `describeMelee` 1252-1330; `ballClassText` 808-812; John field text 1264; `MAX_MELEE` 1232.
- `jev-harness/src/executor/reflex.mjs`: `stopsBall` (about line 104), `punchBack`, `cheapestStopMp`.
- **Changed 2026-11-30 (`ed61c4c`, the one block rule):** `stopsBall` and `punchBack` no longer decide whether the block
  hands over. The block keeps the keys only until the model answers an ask sent after the ball or weapon came into
  view; that answer stands, a reflecting special or a punch included. (Before: `loop.mjs:305-314` ran `stopsNow` and
  `punchTakes` ahead of the block.)
- `jev-harness/src/lf2data/profile.mjs`: `clashOf` 720-722, `shieldOf` 833-837, John field wiring at 424 and 1102.
- `jev-harness/src/state/enemykit.mjs`: `punchReturnReason` ~66-75, `ballOf` ~95-107, `ballText` 124-136, line 361 ("Any punch or kick of its sends a normal ball of yours back at you.").

Gap: the melee specials' own option text does not mention ball send-back. The enemy-side "sends a normal ball back" line is collected but never used.

## Fact School and flip families

- `neon-plan/factschool_gen.py`:
  - `PUNCH_VS_BALL_POOL` 614-620; `punch_vs_ball_of` 698-705; `punch_vs_ball` used at 1250-1261.
  - `ballReturnLine` defined at 227 and 358, collected but never used.
  - `ball_rules` items ~1920-2017.
  - `stale_fact` in `neon-plan/r4/filter_r4b.py:70-75` drops Freeze ball1 ball_clash and Dennis chase_ball punch_vs_ball items.
- Emitted `punch_vs_ball` items in `neon-plan/factschool-r4.jsonl` cover: Davis ball1, Deep blast, Dennis ball1 and chase_ball, Firen ball1, explosion and flame, Freeze ball1, Henry blastpush and super_arrow, John DA_action and biscuit, Louis blastpush, Woody ball1.
- Flip families:
  - `neon-plan/build-flips-extra.mjs`: `punch_back_vs_strong_ball` spec 232-236, builder 844-880, header line 15.
  - `neon-plan/build-flips-extra2.mjs`: `reflect_special_vs_strong_ball` spec 265-272, builder 1056-1120, header 17, `REFLECT_FIGHTERS` 466, `isReflectingMeleeSpecial` 692-693.
  - Data: neon-plan/data-r6-calc/flips-train-extra.jsonl (deleted 12-04) and `flips-train-extra2.jsonl` (300 each), `flips-dev-extra*.jsonl` (40 each).
- Finding: Fact School's ball items and the flip families teach "don't reflect against strong balls". None rewards reflecting over cancelling when a normal ball is coming and reflecting wins the exchange.

## Gaps

1. No per-move reflect check for most fighters' melee specials in this pass. Only Woody cleg is verified move by move.
2. Deep jump_sword_Da and jump_sword_Uj: no kind-0 box in the entry chain, so reflect status is unverified.
3. Melee specials' option text omits send-back.
4. `ballReturnLine` is collected and unused.
5. Fact School never teaches reflecting as the preferred answer to a normal ball.
6. John's force field reflect path (profile.mjs 424, 833-837, 1102) was not fully traced.

## Summary

1. Woody cleg (input Da, MP 50, startup 3, 3 hits) is the hand-spin move. It reflects normal balls (3000) only, via effect-0 and effect-4 kind-0 boxes on frames 262-268.
2. Rebounding base balls: Davis, Dennis (both), Firen ball1, Freeze ball1, Woody, Jack, John.
3. Fire (Firen flame) destroys balls. Freeze's fists and sword turn the 7 listed balls to ice and send them back (corrected 11-26).
4. Rebound spawns at frame 31; Deep's ball (203) has none, so a punch or the field makes it vanish.
5. John's force field sends back normal balls and the biscuit; Deep's ball, the super arrow and ball-breakers vanish; arrows and stars fall (corrected 11-26).
6. Henry arrows and wind do not reflect (no rebound spawn).
7. Melee reflect status for Davis, Dennis, Woody fly_crash, Louis, Rudolf and Deep was not re-verified move by move in this pass.
8. The bot's option text omits send-back on melee specials, and `ballReturnLine` is unused.
9. Fact School and flip families teach "don't reflect vs strong balls" only, never reflecting over cancelling.
10. Gaps are listed above; no project file was edited other than this report.

## Move-vs-projectile interactions catalogue

Scope: the 10 base fighters. "Ball" means any enemy energy ball or thrown weapon. States: 3000 normal, 3006 piercing, 3005 breaker, 1000-1003 thrown weapon flight (henry_arrow1), 18 fire flame (firen_flame). Data: `jev-harness/build/<fighter>.json` (frames) and `_profiles.json` (MP, entry, spawns). Engine: `LF2-Remastered(The Game)/resources/app/px.js` byte offsets as in `jev-harness/scratch/enemy-kit/ball-rules.md`.

Correction to the section above: `deep jump_sword_Da` (Da, MP 75, entry 260) does have kind-0 boxes (effect 1, injury 54, bdefend 60), so it reflects normal balls. The open item is `jump_sword_Uj` (entry 266), which has no itr boxes.

### Engine rules used (px.js)

- A fighter's kind-0 box (effect 0, 1, 4 and other non-fire) hitting a state-3000 ball rebounds it to frame 30 (px.js 907323, 907809). Effect 4 boxes cannot hit fighters, so they are ball-only reflectors (px.js 893563).
- Effect 2 (fire) from a fighter box destroys a 3000 ball instead of rebounding it (907323 with effect 2 test).
- A 3005 (breaker) attacker destroys a 3000 or 3006 victim (907323, 908158). Fighter attacks cannot touch a 3005 or 3006 victim (907323 victim exclusion).
- A 3006 (piercing) attacker destroys a 3000 victim and survives; it does nothing to a 3005 victim. Piercing vs piercing and breaker vs breaker both cancel (908698).
- Kind 9 (John field) reflects 3000 and 3006 balls (913758), and sends a 3005 ball to frame 40, so the wind is removed (914100).
- A ball's or flying weapon's hit (not held, dh>=0) destroys a 3000 ball (907323, 908158).
- Freeze (id 8) and the ice sword (213) convert base balls 200, 203, 205, 206, 207, 215, 216 into freeze_ball data before rebounding (907809, 908343). freeze_ball (209) cannot be hit by base balls except through kind 9 (893359).
- Kinds 15 and 16 (Freeze whirlwind, ice column) act on fighters only (916486).
- While a fighter has no bdy box (frames with NOBDY), no ball can hit it (ZLbB needs a bdy box).

### Catalogue

"In training?" uses the four allowed values. Counts are from neon-plan/data-r6-calc/facts/train.jsonl (deleted 12-04) (rg -c on the move name or kind) and neon-plan/data-r6-calc/flips-train-all.jsonl (deleted 12-04). Family counts are rows whose text names the move, so they overcount slightly.

| # | Move (input, MP) | Interaction | Data evidence | In training? |
|---|---|---|---|---|
| 1 | Woody cleg (Da, 50) | Reflects normal balls via effect 0 and 4 boxes, frames 262-268 | woody-r.txt:1376-1400; build/woody.json frames 262-268 | Only as the move to AVOID: in reflect_special_vs_strong_ball, special_cleg is the ruled-out option in 63 of 300 pairs (checked 2026-11-26: "don't reflect a strong ball"). Nothing trains it as the better answer to a normal ball: **Not yet** |
| 2 | Any fighter punch or kick (kind-0 box, effects 0/1/4) | Rebounds a normal ball, not piercing or breaker | px.js 907323, 907809 | Fact School: punch_vs_ball, 26 train rows over 13 enemy balls (factschool_gen.py 698-705, 1250-1261) |
| 3 | John force field (Fj, 100) | Sends back normal balls and the biscuit; Deep's ball and Henry's super arrow vanish (no copy at frame 31); removes breaker (frame 40); knocks flying weapons out of the air (corrected 11-26, engine-proofs F1-F2, W5) | build/john_ball.json frames 60-65; px.js 913758, 914100 | Fact School: field_vs_normal_piercing 2 rows and field_vs_ball_breaker 2 rows (factschool_gen.py 1272); "piercing is sent back" is wrong for the super arrow |
| 4 | Firen flame (explosion Uj 300, flame Dj 150; flying flame object 211) | Destroys normal balls it touches (effect 21/22), never reflects; cannot destroy 3005 or 3006 (victim exclusion) | build/firen_flame.json frames 1-9 effect 21, frames 52 effect 20; px.js 893563, 907323 | Fact School: ball_clash, 6 rows each for Firen explosion and flame (factschool_gen.py 679, 1240) |
| 5 | Firen burn_run (Fj, 75), fire run on ground | Own box effect 2 on frames 257-261 (injury 45, bdefend 16, dvx 10): a normal ball it touches is destroyed, so the run carries on through it; no reflect; a piercing ball is not changed by the box | build/firen.json frames 255-261; px.js 907323 | Flip pairs: ball_into_flame, 39 rows (the flame object destroys a normal ball; burn_run named in 2 rows). Run vs piercing ball: Not yet (unverified). Facts for burn_run (72) are ground_fire_block and ground_fire_effect only |
| 6 | Firen fire run vs piercing ball (owner's claim: the run is stopped by or follows a piercing ball) | Not confirmed in data: box effect 2 does not touch 3006, but whether the piercing hit lands on the run is not traced | as row 5 | Not yet (unverified) |
| 7 | Henry blastpush and Louis blastpush (Fa, 150; wind object 204, state 3005) | Breaker: destroys normal and piercing balls, cannot be reflected; ball-breaker text in CLASH_TEXT.all | build/henry_wind.json state 3005 frames; px.js 907323, 908698 | Fact School: ball_clash, 6 rows each (Henry and Louis blastpush) |
| 8 | Henry super_arrow (Fj, 200; arrow2 208, state 3006) and John biscuit (Ua, 250; object 214, state 3006) | Piercing: destroys normal balls, survives them; cancels a piercing ball, and does nothing to a breaker | build/henry_arrow2.json, john_biscuit.json; px.js 907323, 908698 | Fact School: ball_clash, 6 rows each; "goes through normal balls, wiping them out" in 15 and 18 rows of the super_arrow and biscuit ball_class facts |
| 9 | Henry 5_arrow (ja, 150, arrow object 201) and Henry punch arrow | Thrown weapon flying in state 1002 (frames 40-55, volley 140-155), with a hit box and a body box. Against a normal ball both stop: the ball is destroyed and the arrow knocked out of the air (corrected 11-26, engine-proofs W4) | `framechain.py henry_arrow1 40` | Not yet (5_arrow appears only in ball_class facts, 6 rows) |
| 10 | Freeze ball1 (Fa, 100, object 209) | Converts base balls (200, 203, 205, 206, 207, 215, 216) to ice and sends them back; does not convert other balls | px.js 908158, 907809; build/freeze_ball.json frame 40 | Flip pairs: ice_ball_converts_ours, 300 rows (build-flips-extra2.mjs 71) |
| 11 | Freeze Sword (Dj, 150, weapon7 213), and any held weapon | A held weapon's swing sends a normal ball back as a fist does; the ice sword sends the 7 listed balls back as ice (engine-proofs M2-M3). **The harness never tells it:** with a weapon in hand the punch option becomes "Swing your ...: damage" and drops the send-back line (`options.mjs:157-163`), and `punchBack` times the fist, not the swing | px.js 908343 | Not yet (Sword: 30 fact rows, none about balls) |
| 12 | Freeze Whirlwind (Uj, 300) and Down_punch (Fj, 150; column 212) | Whirlwind pulls fighters only (kind 15). Down_punch's columns break against any ball and destroy a normal ball they meet; piercing balls and ball-breakers go through them. It is not a ball-breaker, though our option text says so (corrected 11-26, engine-proofs S1, open-issues #11); `stopsBall` acted on it until the one block rule (`ed61c4c`, 11-30) | `framechain.py freeze_column 100` | Fact School: ball_clash, 6 rows each (Whirlwind and Down_punch) |
| 13 | Dennis chase_ball (Ua, 100; object 215, homing) | Rebounds normal balls (frames 30-31); breaks the guard on block (bdefend 60) | build/dennis_chase.json; ball-rules.md row 103 | Fact School: ball_clash, 6 rows |
| 14 | Dennis c_foot (Fj, 75; rushing kick, effect 4 and effect 0 boxes) and many_foot (Da, 75) | Reflect normal balls with the effect 4 box (ball-only) | build/dennis.json (c_foot frames with ef4 inj45 fall70; many_foot ef4 inj45). The "whirlwind kick" the owner names (24b64f93:9224) is not a Dennis move in the data; c_foot is the closest | Flip pairs: punch_back_vs_strong_ball, 156 rows name c_foot and 156 name many_foot (of 300) |
| 15 | Davis ball1 (Fa, 40; object 207) and singlong (Ua, 225) | ball1 spawns a normal ball. singlong has effect 0 boxes (bdefend 60) that rebound a 3000 ball; no NOBDY frames except 300-301 | build/davis.json frames 300-307; px.js 907323 | Fact School: ball_clash 6 rows for ball1; invulnerable_window 6 rows for singlong (factschool_gen.py 1555) |
| 16 | Davis many_punch (Da, 75) | Effect 4 box (ball-only) rebounds normal balls | build/davis.json | Fact School via row 2 (generic punch_vs_ball); no move-specific row |
| 17 | Woody teleport_Uj (Uj, 50) and teleport_Dj (Dj, 50) | Teleport frames 278-285 (Uj) have no bdy: balls pass through the vanish. Dj frames 293-300 likewise | build/woody.json frames 275-303; _profiles teleport_to_enemy and teleport_to_ally | Fact School: invulnerable_window, 6 rows for teleport_Uj. teleport_Dj: Not yet (no rows). Option text "Vanish for N ticks" (options.mjs 1160) is not a ball statement |
| 18 | Woody fly_crash (Fj, 200) | No body on frame 253 of the flight; balls can pass that tick | build/woody.json frames 250-257 | Fact School: invulnerable_window, 6 rows |
| 19 | Woody ball1 (Fa, 125; object 206) | Spawns a normal ball, which rebounds from a fighter's box | build/woody_ball.json frame 31 spawn | Fact School: ball_clash, 6 rows |
| 20 | Deep blast (Fa, 75; object 203) | Spawns deep_ball, which vanishes on rebound (no frame-31 copy) | build/deep_ball.json (no frame-31 spawn) | Fact School: ball_clash, 6 rows |
| 21 | Deep dash_sword (Fj, 150) and jump_sword_Da (Da, 75) | Reflect normal balls: effect 4 boxes (dash_sword) and effect 1 boxes (both) | build/deep.json | Only as the move to AVOID: special_dash_sword is the ruled-out option in 62 pairs of reflect_special_vs_strong_ball (checked 2026-11-26). As the better answer to a normal ball: **Not yet** |
| 22 | Deep jump_sword_Uj (Uj, 75) | No itr boxes in the chain (entry 266): no reflect | build/deep.json entry 266 | Not yet (unverified) |
| 23 | Louis 1000foot (Fj, 50) | Fighter box effect 0 (bdefend 5) on frames 247-258: reflects normal balls | build/louis.json | Not yet (unverified) (1000foot: 15 fact rows, none about balls) |
| 24 | Louis r-catch (Uj, 100, state 9) and transform (ja) | transform frames 300-322 have no bdy (state 15): balls pass through | build/louis.json transform entry | Fact School: invulnerable_window, 6 rows for transform |
| 25 | Rudolf jump_sword (Fj, 0) | Fighter box effect 1 (injury 35, bdefend 16): reflects normal balls | build/rudolf.json frames 273-281 | Not yet (unverified) |
| 26 | Rudolf punch_Fa (Fa, 100; object 202 rudolf_weapon) | Spawns a weapon, not a ball; the weapon's reflect status is not traced | build/rudolf.json frames 285-289 | Fact School: ball_class, 6 rows (class only, not a reflect fact). Interaction: Not yet (unverified) |
| 27 | Rudolf disappear (Uj, 350) | State 15 frames 250-257 keep their bdy boxes, so balls are not shown to pass through. Invisibility itself is not checked | build/rudolf.json frames 250-257 | Not yet (unverified) (disappear: 10 rows, not invulnerability) |
| 28 | John DA_action (Fa, 75; object 200) | Spawns a base ball that rebounds from fighter boxes | build/john_ball.json frame 31 | Fact School: ball_clash, 6 rows |

### Owner's words (recall, role you)

- 65a5618e:17701 (2026-11-06 22:32): "his fire run also ignore or blocks certain attacks just like the special arrow of henry's i believe his run isn't affected by some of the"
- 24b64f93:8107 (2026-11-11 23:12): "he did a fire run there was fire on the ground"
- dd24a734:3204 (2026-11-19 03:26): "we don't handle the case for his fire runs on the ground and we don't step out of it"
- 0d559165:3137 (2026-10-18 21:42): "we have from our piercing ball that goes through any regular balls"
- c19bef27:5 (2026-11-01 21:52): "Henry's special arrow that sweeps or goes through or overrides the enemy's regular projectile and actually goes into the enemy"
- 24b64f93:387 (2026-11-11 10:32): "a special that reflects the fire projectile"
- 24b64f93:3823 (2026-11-11 13:31): "i've only meant it for melee attacking/ punching an enemy projectile to reflect it"
- 9e623e2a:1210 (2026-11-22 16:43): "they reflected back on us as a projectile that damages us"
- 7dd96416:10 (2026-11-23 19:12): "the moves we fussed over: the force field, the flute and Firen's fire run"
- 24b64f93:9224 (2026-11-12 11:54): "Dennis's energy chains, Firen's fire run and fire breath, Dennis's whirlwind kick"

The owner's "goes through normal balls" for the fire run is partly supported (row 5: the flame destroys normal balls it touches). The "stopped by a piercing ball" part is now settled by the code (11-27, engine-proofs R2-R3): the fire cannot change a piercing ball or mark it as hit, so its hit lands, and any landed hit ends the run. Row 6 below is kept as first written; no game has tested it.

### Yet to join the training data

- Firen burn_run vs normal and piercing balls (rows 5-6): no fact or flip row for the run itself.
- Henry 5_arrow ball interaction (row 9).
- Freeze Sword converting base balls (row 11).
- Dennis c_foot and many_foot (row 14): only flip rows name them, no fact.
- Deep jump_sword_Da and dash_sword as fact rows (row 21): flip rows only.
- Louis 1000foot ball reflect (row 23).
- Rudolf jump_sword reflect and disappear (rows 25, 27).
- Rudolf punch_Fa weapon interaction (row 26).
- Woody teleport_Dj (row 17).
