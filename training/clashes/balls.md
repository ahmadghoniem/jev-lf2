# Projectile clashes: LF2 Remastered, base fighters

**2026-11-26: the rules, with a check for each, are now in [engine-proofs.md](engine-proofs.md). Where this file
disagrees, that file wins. The lines it got wrong are corrected below and marked (corrected 11-26).**

**Current as of 2026-12-01:** a ball against the block is handled by the one block rule (`ed61c4c`, 11-30): the
reflex block keeps the keys only in the last 6 ticks, or until the model has answered after seeing the ball, so
`stopsBall` (mentioned below) no longer decides anything there. Text fixes listed below as "next build" (open-issues
#11-#14, #16, #18) were built in jev-harness 4487357 (12-01); what is left is `housekeeping-1202.md` A8. Hitting a falling enemy with a ball:
LEDGER "Game rules we kept working out" (fall over 40 or a burning body).

Read-only research. Engine ground truth is `px.js`, the hit resolver `IgUc` in the game bundle. The bundle is one minified line, so px.js positions are given as `px.js:1185 @char N` (character offset of the match in the file). Data files are `C:/LF2-Remastered/LF2-Remastered(The Game)/resources/app/_res_data/<name>-r.txt`. Object ids are in `_res_data/_data.txt` (lines 3-70). Fighter files: `<fighter>-r.txt`.

## 1. Classes and the engine rules

Object type 3 is a ball or projectile. Type 1 is a thrown weapon (arrow, shuriken). Type 0 is a fighter. The clash logic only runs on the target, so the attacker's state matters only where the rule names it.

| Class | Ball state | Objects (id) | Source |
|---|---|---|---|
| normal | 3000 flight | davis 207, dennis 205, woody 206, deep 203, john 200, dennis_chase 215, jack 216, firen_ball 210, freeze_ball 209 (ice flag) | `_data.txt:41-57`; `enemykit.mjs:101` (`'normal'`); `reflex.mjs:102` |
| piercing | 3006 | henry_arrow2 "super arrow" 208 (frames 0-5, 11), john_biscuit 214 | `henry_arrow2-r.txt:12-48`; `john_biscuit-r.txt:12-56`; `enemykit.mjs:101` |
| breaker ("strongest") | 3005 | henry_wind 204 from Henry's blastpush (action 0) and Louis's (actions 50 and 51, in front and behind). Woody's fly_crash (action 20) and Rudolf's (60, 70) spawn a puff and smoke, not a ball (corrected 11-26, engine-proofs S2-S4) | `henry_wind-r.txt:14-32,138`; `louis-r.txt:1251,1260`; `woody-r.txt:1344`; `enemykit.mjs:101` |
| column | 15 (body box, effect 30) | freeze_column 212 (actions 50, 60) | `freeze_column-r.txt:12-70,110` |
| flame | 18 (effect 21) | firen_flame 211 | `firen_flame-r.txt:17-34`; `enemykit.mjs:101` |
| whirlwind | 15, kind 15/16 hits, no body box in frames 150-155 | freeze_column 212 (action 150) | `freeze_column-r.txt:211-233`; `enemykit.mjs:100` |
| thrown weapon | 1002 while thrown; type 1 | henry_arrow1 201, rudolf_weapon 202 | `henry_arrow1-r.txt:195-221`; `rudolf_weapon-r.txt` (state 1002 frames) |

### Engine rules (px.js `IgUc`, hit resolution)

- **R1 Ball gate** (`px.js:1185 @905524`). The target is a ball (type 3). It is destroyed, going to frame 20 'hit' (state 3002), when its own frame is not 3005 and (its frame is not 3006 or the attacker's frame is 3005). So: normal dies to anything; piercing dies only to a breaker; breaker dies to nothing here. Frame 20 is "hit" then "disappearing" (3004), e.g. `davis_ball-r.txt:87-126`.
- **R2 Same kind cancel** (`px.js:1185 @906919`). If both are 3005, or both are 3006, both are set to frame 20. Both vanish.
- **R3 Rebound** (`px.js:1185 @906096`). Outside R1's kill, if the attacker is a fighter (type 0) or a ball being sent back (`dh<0`), the target goes to frame 30 'rebounding' (3003). Frame 31 spawns a copy of itself facing back, e.g. `davis_ball-r.txt:103-109`. Deep's frame 31 spawns nothing (`deep_ball-r.txt:79-86`), so its ball vanishes after a punch, as `options.mjs:796-799` says. A punch on a 3005 or 3006 target never reaches this branch (R1 gate), so it does not rebound.
- **R4 Ice turn** (`px.js:1185 @905871`, `@906096`). A freeze_ball (209) hitting a target whose id is in `[200, 203, 205, 206, 207, 215, 216]` makes the target take freeze_ball's object, sets its group to the attacker's, and sends it to frame 40. So it turns to ice and flies back for your side. Freeze's own fighter (id 8) hitting the same list converts too. The list matches `enemykit.mjs:53` (`ICE_TURNS`).
- **R5 Thrown weapon** (engine-proofs W2-W3). A thrown weapon in state 1002 that hits anything, or is hit, goes to a random frame 0-15 (`we(238,16)` is a random number, not frame 238): in the sky, no hit box, so it falls. A weapon that is hit takes the hitter's side. No rule destroys one (the arrow and the star have 1000 weapon HP). (corrected 11-26)
- **R6 Force field** (engine-proofs F1-F2, W5). A ball that is not 3005 gets frame 30 and John's side; what comes back follows its frame 31: normal balls come back, **Deep's ball and Henry's super arrow vanish**, the biscuit comes back. A 3005 ball goes to frame 40 and vanishes. A flying weapon is knocked out of the air (game-tested 11-15). (corrected 11-26)
- **R7 Pairs** (engine-proofs T1-T2). Both directions are tested before anything resolves; fighters' hits resolve first, then other objects' in slot order. The 7 balls Freeze's ice ball turns cannot hit an ice ball at all (B6), so the ice ball carries on. (corrected 11-26)

## 2. Per-projectile table

MP is the first `mp` in the move's frame header, from `_res_data/<fighter>-r.txt`. Values above 1000 are `mp % 1000` MP plus `10 * floor(mp/1000)` HP (`profile.mjs:116-118`). Harness move names follow the data label (`special_<label>`, e.g. `special_ball1` in `check-motion.mjs:243`). `options.mjs:1555` calls henry_arrow1 "arrow".

| Fighter | Move (data label, frame) | Projectile obj (id) | Class | Element | MP |
|---|---|---|---|---|---|
| Davis | ball1 (f240), ball2 (f247), ball3 (f253), ball4 (f259) | davis_ball 207 | normal | none | 40 each |
| Henry | punch (f60) and jump_attack (f80), arrow throws at actions 40/44 | henry_arrow1 201 | thrown weapon | none | not in header |
| Henry | 5_arrow (f280), volley at action 141 | henry_arrow1 201 | thrown weapon | none | 150 |
| Henry | super_arrow (f270) | henry_arrow2 208 | piercing | none | 200 |
| Henry | blastpush (f235/f245) | henry_wind 204 | breaker | none | 150 |
| Woody | ball1 (f235) | woody_ball 206 | normal | none | 125 |
| Woody | fly_crash (f250), spawns 204 at action 20 | henry_wind 204 frame 20, a puff (3002, no hit box) | not a ball (corrected 11-26) | none | 200 |
| Firen | ball1 (f235), ball2 (f241), ball3 (f247) | firen_ball 210 | normal | fire | 75 each |
| Firen | burn_run (f255), flame (f267) | firen_flame 211 | flame | fire | 75 / 150 |
| Firen | explosion (f285), spawns 211 at action 109 | firen_flame 211 | flame, stands still | fire | 300 MP + 40 HP (`4300`) |
| Freeze | ball1 (f235) | freeze_ball 209 | normal (ice) | ice | 100 |
| Freeze | Down_punch (f245), spawns 212 at action 100 | freeze_column mother 212 | column via breaker frames 101-103, no body on the mother | ice | 150 |
| Freeze | Whirlwind (f260), spawns 212 at action 150 | freeze_column 212 | whirlwind | ice | 300 |
| Freeze | Sword (f270), spawns 213 | ice_sword 213 | weapon (not a ball) | ice | 150 |
| Dennis | ball1 (f235), ball2 (f242), ball34 (f251) | dennis_ball 205 | normal | none | 40 / 40 / 70 |
| Dennis | chase_ball (f295) | dennis_chase 215 | normal, homing | none | 100 |
| Deep | blast (f235), blast (f242), blast3 (f245) | deep_ball 203 | normal | none | 75 |
| Deep | jump_sword, jump_sword1/2, dash_sword | none (melee, no object spawned) | n/a | n/a | 75 / 150 |
| John | ball / DAA_action2 (f241) | john_ball 200 | normal | none | none |
| John | heal_self, heal_other (f250/f260) | john_ball 200 | normal (heal frames) | none | 350 each |
| John | force_field (f270), spawns 200 at action 60 | john_ball 200 (kind 9 frames) | force field | none | 100 |
| John | biscuit (f300), spawns 214 at action 40 | john_biscuit 214 | piercing | none | 250 |
| Rudolf | punch (f59) and punch (f285), spawn 202 at action 40 | rudolf_weapon 202 | thrown weapon (shuriken) | none | 15 / 100 |
| Rudolf | transform / disappear (f235/f250) spawn 204 at actions 60/70 | henry_wind 204 frames 60-76, smoke (3001, no hit box) | not a ball (corrected 11-26) | none | 150 / 350 |
| Louis | blastpush (f235), spawns 204 at actions 50 (in front) and 51 (behind, facing back) | henry_wind 204, both reach frame 53 (3005) | breaker, both ways | none | 150 |
| Louis | transform (f300), spawns 204 | henry_wind 204 | breaker | none | none |

Notes: Rudolf's `transform` and `disappear` spawn smoke, not a blast (engine-proofs S3). Louis has no ball of his own, only the wind.

## 3. Matchups

### 3a. Class against class (attacker row, target column)

Results for the two projectiles after one meeting, from R1-R5. "Both" means both vanish. "A" means the attacker survives and the target is destroyed.

| ours \ theirs | normal | piercing | breaker | column | flame | thrown weapon |
|---|---|---|---|---|---|---|
| normal | both (R1, R7) | ours dies, theirs lives | ours dies, theirs lives | both (R1) | ours dies, flame lives (flame has no body, so it is never a target) | ball dies, weapon knocked (R5) |
| piercing | theirs dies, ours lives | both (R2) | ours dies, theirs lives | theirs dies, ours lives | flame never hits 3006, no clash | weapon knocked, ours lives |
| breaker | theirs dies, ours lives | theirs dies, ours lives | both (R2) | theirs dies, ours lives | no clash | weapon knocked, ours lives |
| column | both | column dies, piercing lives | column dies, breaker lives | n/a | n/a | n/a |
| flame | theirs dies, flame lives | no clash | no clash | n/a | n/a | n/a |

The table is by class. Ice (209) and fire (210) are normal balls by class; the element plays no part in the clash except the R4 ice turn on the listed normal balls. The column row reads from the column's side: a column meeting a piercing or breaker ball is destroyed by it (R1), and the column's own attack does not kill either.

### 3b. Answers asked for

**(a) Which Deep move beats or eats Henry's regular arrow (henry_arrow1) and henry_wind?**

- Deep's ball (blast, 203, normal). Against henry_arrow1 (thrown weapon, 1002): **both stop** (engine-proofs W4). Deep's ball is destroyed, and the arrow is knocked out of the air and falls. The blast stops one arrow and does not go on to Henry. (corrected 11-26: this line said the arrow "keeps flying" and beats the ball)
- Deep's melee (jump_sword, dash_sword) is a fighter attack. On a weapon it gives frame 239 and the attacker's group (R5), so it knocks the arrow and does not destroy it.
- Against henry_wind (breaker, 204): Deep's ball is destroyed (R1), the wind survives. Deep's melee is skipped because the target is 3005 (R1 gate). Deep has no breaker or force field move, so no Deep move beats henry_wind.

**(b) Ice vs fire: do an ice ball and a fire ball cancel equally?**

Yes, from the engine. freeze_ball (209) and firen_ball (210) are both normal balls (3000). 210 is not in `ICE_TURNS` (R4), so neither takes the conversion branch. Each is destroyed by the other under R1, and R7 processes both directions, so both vanish (R2 does not apply, since neither is 3005 or 3006). The factschool fact `ball_ice_vs_normal_fire` (factschool_gen.py:2021-2033) says the same. Against the 7 balls on the ICE_TURNS list, the ice ball wins outright: theirs comes back as ice, and the ice ball flies on (engine-proofs B6).

### 3c. Which of our moves beat which enemy projectile

- **Enemy normal balls** (davis, dennis, woody, deep, john, freeze ice, firen fire): our piercing (henry super arrow, john biscuit) kills them and survives; our breaker (henry wind, louis wind; Woody's fly crash spawns a puff, not a wind, S2) kills them and survives (R1). Our normal balls trade with them (both vanish). Our punch rebounds them (R3). Freeze's ice ball converts the ones in `ICE_TURNS` (R4). Against fire or flame, the trade rule applies.
- **Enemy piercing** (henry super arrow 208, john biscuit 214): only our breaker (henry wind) kills them. Our normal balls die and do not touch them. Our piercing trades (R2). Punches skip them.
- **Enemy breaker** (henry wind 204, Louis's wind; Woody's and Rudolf's wind-object spawns are a puff and smoke, engine-proofs S2-S3): nothing in the ball branch beats it. Our normal balls and piercing balls die, and the wind survives. The only thing that cancels it in the engine is John's force field (R6: frame 40). Our breaker vs their breaker trades (R2).
- **Enemy column** (freeze columns 212): our normal, piercing and breaker balls all kill it. Column and normal trade (R1). Column does not kill breaker or piercing (R1 gate).
- **Enemy flame** (firen 211): has no body box, so nothing can hit it, so nothing can beat it. It burns normal and ice balls. Our piercing and breaker balls pass through with no clash (no body to hit, R1 gate).
- **Enemy whirlwind** (freeze 212 frames 150+): no body box in frames 150-155, so balls pass through it (`enemykit.mjs:128`). I did not confirm that its kind 15 hit never touches balls.
- **Enemy thrown weapons** (henry_arrow1 201, rudolf_weapon 202): never destroyed, only knocked out of the air. Our normal ball and the weapon both stop. Our piercing or breaker ball knocks it out of the air and goes on (engine-proofs W4). (corrected 11-26)

## 4. Mismatches: Fact School and option text vs the engine

1. **Breaker vs breaker** (`enemykit.mjs:126`, `options.mjs:1114`, `factschool_gen.py:681-682`, `factschool_gen.py:605`). The text says the breaker "wipes out any ball it meets and carries on". Engine R2 (`px.js:1185 @906919`): a breaker meeting a breaker sets both to frame 20, so both vanish. The text is wrong for that pairing.
2. **Piercing vs piercing** (`enemykit.mjs:127`, `factschool_gen.py:683-684`). The text says piercing "goes through normal balls" and "only a ball-breaker stops it". It leaves out that two piercing balls cancel each other (R2). Omission, not a contradiction.
3. **Freeze's Down_punch column: confirmed mislabelled, on our side, not the enemy's** (corrected 11-26). The enemy text already says "a row of ice columns" (`enemykit.mjs` `ballOf` skips frames with no box). Our own option text ends "Ball-breaker." (in all 461 training rows that offer it, and live in `2026-11-25T23-31-40`). `stopsBall` also treats it as beating every ball. Both come from `clashOf` (`lf2data/profile.mjs:720`), which counts the column mother's box-less 3005 frames 101-103 (engine-proofs S1). open-issues #11.
4. **John's force field vs thrown weapons.** Settled (corrected 11-26): the field's kind-9 box acts as a normal hit on a weapon flying in state 1002, so the weapon is knocked out of the air and falls harmless (engine-proofs W5; game-tested 11-15). "Disarmed" is loose but not wrong; "knocked out of the air, falls harmless" was the wording proposed on 11-15 (24b64f93:14095).
5. **Flame** (`enemykit.mjs:129`). Says it burns away "a normal ball". Engine: it kills any ball that is not 3005 or 3006, including ice and fire balls. It does not touch piercing or breaker. The text is incomplete, not false.
6. **Column** (`enemykit.mjs:130`, `factschool_gen.py:693-694`). "A ball that meets the ice breaks it, and a normal ball is wiped out with it." The engine kills the column with any non-breaker ball, piercing included, and a breaker passes through it. Incomplete.
7. **Missing reference**. `enemykit.mjs:9` says the rules live in `scratch/enemy-kit/ball-rules.md`. That file does not exist in the repo (`rg` found no `ball-rules.md` in C:/LF2-Remastered).
8. **ICE_TURNS vs fact**. `factschool_gen.py:2021-2033` says an ice ball "turns base normal balls into ice balls on its side". The list in `enemykit.mjs:53` and the engine (`px.js:1185 @905871`) agree on `[200, 203, 205, 206, 207, 215, 216]`. No mismatch.
9. **Punch on normal ball**. `enemykit.mjs:136` and `factschool_gen.py:PUNCH_VS_BALL_POOL` say "sends it back" or "makes it vanish" depending on whether the ball has a copy at frame 31. Engine R3 agrees.
10. **The field's "a normal or piercing ball is sent back"** (`enemykit.mjs:293`, `options.mjs:1281`, Fact School `field_vs_normal_piercing`). Deep's ball and Henry's super arrow vanish in it instead (no copy at frame 31); the biscuit comes back (engine-proofs F1). Added 11-26, open-issues #12.
11. **Ice ball against the 7 balls it turns** (`enemykit.mjs:134`, Fact School `ball_ice_vs_normal_fire`): the text says theirs "turns to ice and flies back". It leaves out that the ice ball flies on as well (engine-proofs B6). Added 11-26, open-issues #13.

## 5. Not confirmed

- (Settled 11-26: the ice ball against a listed ball, engine-proofs B6; a thrown weapon is never destroyed, W3; the field against weapons, W5; Rudolf's spawns are smoke, S3; kinds 15 and 16 touch only fighters and some weapons, never balls, from IgUc's kind 15/16 branch.)
- Breaker against breaker and piercing against piercing (engine-proofs B4): engine reading, no game test; the owner
  (11-27) takes the code as enough; items 1-2 of section 4 were fixed in the enemy text in jev-harness 4487357 (open-issues #14).
- Henry's arrow throws (punch f60, jump_attack f80) have no `mp` header, so their MP is not in the data.
- Deep's "strike": the data only shows melee frames, no projectile object.
