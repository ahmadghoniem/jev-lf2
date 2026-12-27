# Touch-up plan

Goal: find what made the 12-12 model lose about 259 HP a game where the 12-05 one won about 132, with each cause
measured in the saved games, then land the owner-approved touch-up on branch `touchup` (nothing is built, reverted,
rebuilt or retrained without the owner's go; `README.md`). The owner's words are in `README.md`; what is already
verified is in `findings.md`.

## What we can and cannot separate with the games we have
| Arm | Model | Harness |
|---|---|---|
| baseline (25) | 12-05 | `d163912` (tag `harness-1205`) |
| step 160 (40), step 40 (6) | 12-12 | tag `harness-1212` (`1cfaed5`; `main` is frozen at `a05af05` with identical code; touch-up fixes live on `touchup`) |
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
| H2 | On 12-12 `main`, the model's answer was dropped after every reflex or hit, so the fighter stood idle | `08afc6d`, `f9e748e` (12-06), `7dd30eb` (12-11) | F2 numbers; per reflex end: what the pending answer was, its age, whether the old rule would have used it | F2 verified (74% of idle HP while helpless; ~94 HP/game actionable bound); reverted on `touchup` (`97e805f`); Neon 70b53d36 audited reflex ends (waiting on the owner below) |
| H3 | Training pushed block up and attacks down: no attack rows, 28% of pairs about block | data-t8 recipe (`9b40db8`, `--skip-fight-rows`) | per pair family: how often block is the raised option; replay step 160 vs baseline on the same saved asks | F3, F4, F10, F14, F17 verified (45% defend, two-board contrast + no attack rows; contrast options waiting on the owner) |
| H4 | Attacks missed on 12-12 `main` because the executor no longer walked in, lined up or held an attack until in reach | `f9e748e` C2 (12-06), `3d28564` (12-08), `7dd30eb` (12-11), the 12-12 removals | per attack pick: distance and line gap at the press, did it touch; baseline vs step 160 vs old-exec | F3 hit rate, F5 (26.5% `new_answer` cancels) & F13 (off-line shots) verified; line hold (`34f7d1f`, `a21380b`) and steering (`6d8da63`, `87f9f68`) restored on `touchup`; distance cause open |
| H5 | The menu and state text drifted, so the model reads asks unlike its training | renames `4e01707`, text cuts `3c5e8da`, `66813de`, raw fall `df4ad87`, hides | diff one fixture's ask on `d163912` vs `main`; data-t8 rows rendered by today's code (they should match) | F19 measured ask length; fixture diff open |
| H6 | The checkpoint pick was wrong: step 160 against step 40 and step 0 | eval rules, regrade | eval log per step (`train/models/t8-eval160-bf16/log.jsonl` has every eval) | F15 & F17 verified (steps 0/40/160/320/360 audited from `log.jsonl`; no 12-12 checkpoint downloads, `rulings.md`) |
| H7 | The lessons we taught did not get in, or got in too strongly | pair families, Fact School | per family at step 0/40/160 (eval log); in games, per lesson, the moments it covers and what was picked (e.g. a ball meeting our ball: piercing vs normal; a special short of MP) | F11, F12, F14, F16, F17 verified; per-lesson in-game audit open |
| H8 | The baseline's extra training (1,513 attack rows, 88,570 head rows, 600 steps at lr 8e-6) kept it steadier | recipe | compare eval curves of both runs on the shared probes | open |

## Open research and engine items for the touch-up (consolidated 12-13)
- **R3. Teaching `wait` and `defend` (facts vs rows):** the owner (12-03): "wait when the enemy is down ... and defend when the ball could be blocked ... follow best practices so we don't cloud the model judgment"; "i'm not sure if we should train the model the facts and let it work it out itself or we train it with labels and rows"; against teaching `close_in` when the enemy is down ("closing in to melee range which we don't excel at is not a good idea tbh"). Directly ties to H3 / F4.
- **R4. Looped student recipe (settled 12-14):** random K in `{1, 2, 3}` per step (`training/train/train.py:319`) was chosen on cost over RELOAD's joint 1–4 loss (owner 12-03: "why not 1 to 4 like before?"). Settled on 12-14 (`rulings.md`): stay on the looped recipe (train K in `{1, 2, 3}`, serve K = 2; `findings.md` loop K test).
- **R7. Shared RNG stream across flip families:** `training/build-flips.mjs:54-58` shares one `rnd` stream, so changing one family's pool reshuffles the others (a 12-03 guard-broken edit swapped 801 of 2,187 other train pairs). A seed per family keeps samples stable across touch-up edits.
- **R10. Menu text length (12-03: 252 -> 332 chars/option):** owner (12-03): "when did we agree on that? ... maybe i wasn't fully aware of the magnitute of the decision" (bulk-approved 12-02 `c20dcd73:21057` without length shown). F19 measured ~135 chars/option on 12-12 after text cuts, with total ask length still ~1,120 tokens (vs 500–600 in 11-07) from removed hides and added state fields; check alongside H5.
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

## Done on 12-13 and 12-14 (all on branch `touchup`; 12-14 commits carry session receipts)
- 12-13: `79c7cc0` `hp_ceiling` removed and flight-time damage cleaned up; `97e805f` answers survive a reflex and HP loss; `5f9f1eb` menu rows (even explosion, summoned weapon standing swing); `34f7d1f`, `a21380b` line hold restored; `6d8da63`, `87f9f68` run/dash/special steering restored.
- Night of 12-14 (session ffb9f88e:3874): `dd38192`, `c3fa77a` gust window (extended to all special-only shots in `19a51c9`; all undone 12-19, L26); `e34a8b7`, `5afd8e5`, `9c7b213` no
  accidental rolls; `3ad77ba`, `bddbbc1` MP pair cleanup; `5e0fdad` late window-only picks dropped.
- Owner's Hypermark notes (session 9e9174b1:16):
  - `ec5a2f6` Rudolf's transform offered again (reverts the `dcd914e` hide); `stored_form: 'none'` before a catch.
  - `f41b21a` one-on-one only: no ally-only move, ally field or ally fact; John's heal orb described as the engine
    does it (whoever touches it first).
  - `19a51c9` every special-only shot is unseen by the reflex for 6 ticks and never foreseen from the windup (undone
    12-19, L26).
  - `4dfe256` distance damage: "Damage is 55 here; 80 within 220" for every move whose damage depends on distance.
  - `1309417` the flute's reach printed centre-to-centre (176 in front, 182 behind).
  - `f5460f2` Fact School up to 6 options; `3261ca9` price and reach questions without the numbers that answer them.

- Owner's Hypermark notes of 12-15 (`~/.hypermark/feedback/lf2-remastered/index.jsonl` line 67):
  - `d173378` a Defend+forward special with the enemy behind is typed in the usual two beats, no turn tap.
  - `2c625b2` follow-ups asked on the move's first frame, no window timing in their text, a per-game tally
    (`loop.attackReceipts.followUps` in the manifest); `dbdb110` follow-up rounds join the MP pairs.
  - `21fbf18` the scenario report counts a pick its group never tests as "untested".
  - `90ef3ce` Rudolf's transform with nobody caught grades as a fail in scenarios and probes, as Louis's above 150 HP.
  - `e6b2c1a` John's heal orb leaves the menu (a teammate move).
  - Speed and order measured offline (`findings.md` F20); unaffordable picks traced (F21).

- Owner's notes of 12-16 (session a08a1195:14, pasted Hypermark feedback on d8ad5881:1937):
  - `153e03f` a running block rolls only when the first danger lands inside the roll (no body for 12 ticks, Rudolf
    13, Henry 21) and nothing follows within 15 ticks; else it brakes and blocks. The roll-away option is gone.
    On 12-12 main 126 of 132 running-block rolls had nothing due (`scratch/roll-timing.mjs`).
  - `097bb00` a parked block goes through the setup hold when a hit is close (shot within 6 ticks, swing within 3)
    and the special is under half the block's probability (Astra's rule).
  - `69a4354` no routine ask between a special's first key and its first frame when it opens a follow-up.
  - `51de1bd` held moves state their upkeep the same at any MP; Firen and Dennis join the MP pairs.
  - Settled by the owner: heal orb stays off; small-encoder survey and the low/mid/high pass idea dropped; "arrows"
    in the move name accepted; order-free option reading approved for the retrain (not built yet).
- Owner's notes of 12-16, second pass (session cc06fbb5:12, on a08a1195:917): "i'm not looking to do another round of
  training", so anything that teaches the model is in this build or never; harness-only items can still land before
  the next games.
  - `3aa9bdf` Defend and Jump into the same frame are one follow-up, pressed as Defend (Firen's stop, Dennis's kick).
  - Agreed: Neon's F17 fixes inside the existing families (not built yet); no attack rows in this build.
  - Measured: F22 (near-cost MP picks are the unpaired cheapest-ranged moves plus MP regrowth; no new rule) and F23
    (keeping a block through a reflex block: about 0.3 HP a game, not built).
  - Asked to see first: the five hint sentences. Asked for detail: the deferred and dropped lists, the Rudolf
    live-state quiz question, the garbled ffb9f88e:3480 line (it was Neon's "should stay out" executor list read aloud).
- Owner's notes of 12-17 (session cc06fbb5:805 Hypermark, cc06fbb5:1467):
  - `e11fdb3` the three landing bugs ("fix all 3"). `456d16c` one 3-tick reflex window for every move's shot, the
    plain star and arrow included ("make the about 6 ticks even lower like 3 ticks ... match it for all"; F24) (undone
    12-19, L26).
  - `9880766` two hint sentences cut (lying note, run-out edge distance), three kept ("agreed").
  - `addefe7` Rudolf's live-state transform question ("they go in"); grounded rows are all "none" (no model game has a
    stored form).
  - `768200f` the one-board graders block balls again (F25; check-paid-cancel passes).
  - Landing teaching: in (two pair families and four Fact School facts, Neon 3705da7c design; not built yet).
  - Not building: keeping a block through a reflex block ("agreed then dont"); Louis's grab text keeps both outcomes.
  - Council lf2-lastbuild (Sol, Neon): MP pairs for the cheapest ranged special (A/B/C), the edge get-up balance, and
    "answer too old" (both seats: build drop-at-reflex-start and ask-at-reflex-end, keep 250 ms).
  - `a4518a4` "answer too old" changes 1 and 2 built; `fb9599b` John's run/dash attack page.
- Owner's notes of 12-17, third pass (session 67c28c78:12, Hypermark on cc06fbb5:2822):
  - `0166777` "close the distance" one stop at any MP (option B, "go"); the cheapest ranged special and the 40 MP
    balls join the MP pairs. Asked: teach picking it over "close in" by MP (proposal in the reply, not built).
  - `8ad265c` Rudolf's turn-back question grounded on the three caught-foe games ("yes"; note in `findings.md`).
  - Measured: F27 (falls with a shot on our line; the landing menu after a flip), F28 (loops that cannot hit), F29
    (the 12-08 run steering). Loop stop: no executor stop ("i don't want to"); teaching it is agreed in principle,
    design waiting on the owner.
  - `training/research/state-texts.html`: the 33 state texts over three words with suggested short versions, for the
    owner's picks (generator `scratch/state-texts-page.mjs`).

## Decided and not built yet (ledger, from 12-17; the owner, 12-18: "I get the illusion that they have been handled but they have not")
Every owner "go" lands here the same day and leaves only with the commit that builds it. Receipts: Hypermark notes in
`~/.hypermark/feedback/lf2-remastered/index.jsonl` (sessions 67c28c78, 4b3da385); council `~/.mngr/council/lf2-1218-feedback/`.
| # | Decided | Owner's go | Built |
|---|---|---|---|
| L1 | "Close the distance": the MP text back (with MP: stop at shooting range; without: just outside the enemy's punch reach), and MP pairs only from moments where that text reads the same on both boards | 12-18 "that's much better go for it", D5 "this one" | yes (12-19, after the L19 merge): `closeStopAt` by MP; the MP pair audit drops pairs whose close-the-distance text differs; check-motion |
| L2 | Two keys into the same move are one option: the single key over a combination, Defend over Jump; check over the 10 fighters (Deep's jump sword) | 12-17 note 7; 12-18 "agreed" | `sameTargetKeys` (frames.mjs), check-move-names |
| L3 | "Chases" wording: enemy move "that chases you", our move "chases the enemy", Fact School's homing questions; built with the note 5 texts | 12-18 side-chat note | enemy kit, our shot text, video context, Fact School (12-18); frozen-chaser text check is in L9 |
| L4 | State texts (note 5): "blows" both ways, "spawns ice columns", keep "casts a force field" and "teleports next to you"; the block-lock text shortened; leap/rush texts open | 12-17 note 5 | yes (12-19): "spawns ice columns", "blows gust forward" / "blows gust both ways", the block-lock text "locks your block; only a Defend special escapes"; "casts a force field" and "teleports next to you" kept; leap/rush texts unchanged (enemy move distances kept with L19) |
| L5 | Walk-into-a-force-field pairs back, each with proof the walk hits the field | 12-17 note 19 | yes (12-19, ts-pairs1 merge): field_punishes_walk_in, the walk swept against the field box, kept only when the log still shows the field on the arrival tick (27 train / 4 dev on the worktree games) |
| L6 | Invisibility pairs fixed (Rudolf visible vs invisible on the same moment, attacks wrong on the invisible board) | 12-17 note 21; 12-18 "agreed" | yes (12-19, ts-pairs1 merge): the invisible board carries the logged blink; real-moment variant ready but no train game qualifies yet |
| L7 | Landing teaching: two pair families (dash away into the stage edge; dash toward into a hit) and four Fact School facts; plus (12-18 "agreed") rolls through a single shot due within 12 ticks vs a shot landing as the roll ends | 12-17 "in" | Fact School facts yes (12-19, `1dd5c9d`: Defend on the crouch rolls, bodyless roll ticks, dash follows the key and carries a body, dash carry per fighter); pairs yes (12-19, ts-pairs2 merge): `build-flips-landing.mjs` landing_dash_edge, landing_dash_into_hit (real vs real), landing_roll_shot (real vs edited, like falling_enemy_late) |
| L8 | Landing-only menu while flipping and during a plain jump (landing moves, jump attack, what the frame can start; no ground moves); grip menu unchanged; "land normally" is the existing wait, no new option (12-18); the frame's own moves join it as held picks: Rudolf's leap attack mid-flip, Woody's tiger dash from the landing crouch, Woody's teleports in a plain jump (12-18 note 9 "we could add them") | 12-18 "that's fine by me", jump: "it should afaik", grip: "no"; 12-19 "correct" on both menus | yes (12-19): a menu of its own in a flip and in a plain jump's time in the air (landing moves, wait, the jump attack pressed at once, the moves the frame opens); a later wait cancels a held landing pick, nothing else does (2+ answers in one air time, 117 games since 12-12 with asks up to 6 ticks apart, scratch/menu-asks.mjs: 94% of flips, 67% of jumps; the 23%/16% first given split stretches at 3-tick gaps and undercounted); the owner then questioned two picks in one half (12-19, one question per half proposed: L23); check-menu-dispatch covers both menus and the two pick rules |
| L9 | From the game code, not scripted runs (12-19: "figure it out from the game codebase same goes for toher scripted runs"): Rudolf's stored form (turn back, re-take at 0 MP, a new catch replaces it); Freeze's fist and held sword on balls (thrown sword dropped 12-19); John's disk sent back by a force field; the reflect timing (press offsets per ball speed, punch and held sword); the fire-run counters (Woody's knee, Freeze's ice column). Neon reading the code 12-19 | 12-18 "we can do it through a scripted game i agree"; "this could be researched with neon" | yes (12-19, `0583d33`): engine-proofs M7 reflect timing, M8 disk re-home, S6 Rudolf's stored form, R7 ice column vs the run, R8 Woody's knee vs the run, M3 fist/held sword on balls; code only, not checked in a game |
| L10 | Logging for the waiting-block release (released and held cases, per-game totals) and the gaps list | 12-17 note 2; 12-18 M1.11 (which items: open) | waiting-block log (`blockWait` rows, `blockWaits` totals), dropped answers with why (`drops`), the question behind each tick (`askedAt`), steering keys, our height/waiting/form, enemy weapon and form, landing picks made (`landingPicks`) — 12-18; and (12-19 "do it") per tick what the plan did (`did`: line_up, brake with why, roll with dueIn; `did` totals), guard breaks by who and which move (`guardBreaks`), the idle spell after a reflex hand-back (`idleFor`, `idleAfterReflex`) |
| L11 | Sealed-test check: no kind of moment only (or almost only) in the sealed test; train on look-alikes from the other games | 12-18 "correct" | analysis done in side session eb74fc6e, no tracked file changed (result: `scratch/handoff/l11-sealed-reply.md`; nothing lands only in sealed because of the split); its three decisions are L20-L22; 3b dropped (12-19 "agreed"); 3a agreed 12-19 (L25) |
| L12 | The haystack rule in AGENTS.md | 12-18 "go ahead" (4b3da385:2208) | AGENTS.md "Rules" |
| L13 | Offline re-ask of saved questions (model server, no game), then the harness test games: the 15 L20 games (12-19) | 12-17 note 1; 12-18 "agreed" | no (after L1-L8) |
| L14 | F27 corrected (energy balls skipped; all-games sweep; why far flips lost HP) | 12-18 "fix it!" | `ccfcdd7` |
| L15 | Loop-stop teaching: (a) a quiz on real loop moments "can your burning run hit him now?", (b) a pair, lying enemy vs standing in the path; engine check first that a loop can't hit a lying enemy | 12-17 note 17 "agreed" | (a) yes (12-19, `1dd5c9d`: loop_hit_lying, engine check frames 229/230 have no body box); (b) yes (12-19, ts-pairs2 merge): `build-flips-loop-stop.mjs` loop_stop_lying, findings F30 |
| L16 | Option wording: "Fall meter +N.", "Guard meter +N.", run attack "Run in and attack at once …", dash attack "Run, jump into a dash and attack …", the two tails removed; the "reaching" number on run and dash attacks open (it shows the hit box only); the "reaching" basis differs move to move (12-18 research, scratch/reach-real.mjs): owner to pick | 12-18 "agreed" | yes (12-19): "Fall meter +N.", "Guard meter +N when blocked." (the game adds guard only to a blocked hit: px.js @909352; an unblocked hit sets the meter to 45, @901520); run and dash attack endings with L19 |
| L17 | F17 part 4: the out-of-reach rule stops skipping the jump attack | cc06fbb5 (12-16/17), with L5 and L6 | yes (12-19, ts-pairs1 merge): melee_out_of_reach covers the jump attack, air starts matched |
| L18 | Order-free option reading for the retrain | 12-16 "approved for the retrain" (line 87 above) | yes (12-19, `fa6a635`): the encoder lays options down sorted by name, same ask in any order = same scores (`training/train/test_order_free.py`); the restricted-attention half of arXiv 2612.17970 not built; the retrain's sealed lock must be written after it |
| L19 | Decoupling printed harness settings from training data: built on branch `l19-decouple`, merged into touchup 12-19 (the owner: "don't hold back the removal") (cce390c, 408712e; page training/research/l19-review.html). Stop distance drawn 90-300 per board, punch-ball sentence and our reach numbers removed (ablation: the 12-12 student did not read them), jump back and close in never hidden, follow-up cutoff removed, "on your line" at the game's 16, jump attack at tick 5, guard-broken pairs on the board's key delay, Fact School hold row on the timer rule. Kept: the 1-tick special typing (12-04 fix), the six builders' fixed 2-tick boards. Needs: merge, data rebuild, retrain (owner's go), a game batch | 12-18, 12-19 "go ahead", "agreed" (session 4949e88e) | built, not merged |
| L20 | 15 CRAZY training games (5 each) of Rudolf vs Louis, Deep vs Henry, Deep vs John, played by step 160 on today's harness; they also serve as L13's harness test games (12-19: "the 15 games for l20 covers the 5 needed"); prove first that new games land in train; one harness drives the game at a time | eb74fc6e Hypermark 12-18 19:02 ("agreed: play 5-10 crazy training games ...") | no (needs the game window, and the owner's go on timing) |
| L21 | No question while we're held; a question the moment we're released (every release path); an answer that lands while held is dropped. New exception to the 12-11 hiding rule (`rulings.md`). Frozen: owner to rule | eb74fc6e Hypermark 12-18 22:50 ("we can make it so we don't ask while we are being held") | yes (12-19): no question while held or frozen (frozen: 12-19 "agreed since afaik nothing you do can unfreeze you"), an answer that lands then is dropped ("while held"), a question on release; check-menu-dispatch 4e3. Release paths read from the game code; real holds come in the L20 games, no scripted hold runs (12-19) |
| L22 | Fact School questions on the real invisible-Rudolf moments ("can your punch hit him now?") from the ~337 questions in the 10 train games; no timer rebuild, no edited-board pairs | eb74fc6e (12-18/19) | rule rows only (12-19, `1dd5c9d`); grounded rows need a state that logs the invisibility, none in train yet (the cast-animation timer stays turned down) |
| L23 | One question per moment the game reads a key (Neon a7a3dc46): jump, one at take-off (air moves, wait) and one before touchdown (landing moves, wait), no re-ask between them (12-19 "agreed", air-picks-data.mjs: a new danger mid-jump in 27% of jumps, nothing in the air menu protects 9 of 10 fighters); flip, the landing one; fall window, one, timed just before the flip is accepted; grip, two: at the start and after the 4th punch (12-19 "agreed" on (a)); held/frozen none (L21); one re-ask near touchdown on a new danger (open with the rule); Neon's two landing bugs (keys too early on long flips; a landing answer that cannot be replaced). The "later wait cancels" rule removed 12-19 ("i don't want that so remvoe it") | 4b3da385 (12-19 note 3, proposal; "agreed") | yes (12-19) except the late re-ask near touchdown, still open (with "a later wait never cancels" it could only swap roll and dash): no routine asks in jump, flip, fall, grip; jump two (take-off air menu, landing menu at touchdown minus reply+2), flip one, fall one timed to 182/188, grip start + 4th punch (since 12-22 every punch while a throw stays possible, daaa290f:4370 note 1); one retry of an unusable answer; landing keys the tick before touchdown or on 215, a replacing landing pick re-taps; check-menu-dispatch 4h |
| L24 | Remove "reaching N" and the similar travel distances (rush/leap forward N, the dash carries you N, land N further on, you rise N, carries you N across) from the option texts: merged with L19 on 12-19 ("don't hold back the removal i don't care about the moves that goes through achange go for it"), so step 160 plays the 15 games without them. Keep the stop distance, distance-dependent damage, shot ranges and areas (Neon e58454f6); already built on branch `l19-decouple` (cce390c), unmerged. Plus the cleaned-up offline test (one option at a time, realistic numbers; 12-19 "agreed"; model server) | 12-19 "go ahead" | merged 12-19 (from `l19-decouple`); the jump attack's air swing drops it too; the cleaned-up offline test still open |
| L25 | Release the 129 retired-test games to training at the rebuild: move them to train by hand in `training/split-final.json` (val and sealed unchanged) and drop their exclusion in `make-split.mjs`, `train/filter.py`, the `build-flips*.mjs` builders and `scripts/check-data.py` | 12-19 "agreed" (4b3da385 Hypermark) | yes (12-19, `fa6a635`): `moved_to_train` in split-final.json, val/sealed unchanged, every test exclusion removed (`training/train/test_l25_release.py`) |
| L26 | Remove every artificial reaction delay from the reflex, back to before 12-13: every shot (gust, ball, ice column, plain star and arrow) seen from its first frame, and foreseen from the thrower's windup again. Undoes 9cb3bac/dd38192/c3fa77a/19a51c9/456d16c (the 12-13, 12-14, 12-17 rulings); the 6-tick delay A/B on the 12-14 list goes with it | f0e1a8f0 (12-19: "remove any kind of artificial delay, even the one that we've I have asked about for the gust wind"; "Remove all of that. That is how it was meant") | yes (12-19): the window, the shot filter and the windup blindness are gone from `src/executor/reflex.mjs` (`SHOT_UNSEEN_TICKS`, `MOVE_SHOTS`, `gustAge`, `youngShotFilter`, `specialSpawnsUnseen`); the reflex reads a shot from its first frame and the windup as the coming shot, as before 12-13; `scripts/check-dodge.mjs` C14, C17, C18 assert it on the saved moments (the 12-11 gust ticks 432/1430, Louis's and Henry's windup frames, Davis's, Henry's and Rudolf's shots); `rulings.md` and `findings.md` F7, F24, F25 updated; no flag |
| L27 | The false win: the reader stops reading fighters once the match has left the fight (counted as a fix under the 12-14 "patching only" ruling) | f0e1a8f0 (12-19: "For the Phantom win, I recommend counting it") | no |
| L28 | Stage-edge get-up balance: each answer as often as its situation comes up in real games, tied to what decides it (wall distance, room to land); counts first | f0e1a8f0 (12-19: "the balance is needed"; "you do the balancing, agreed") | built (12-19, `ts-swing`): `landingReceipt` in `training/build-flips-falls.mjs` accepts a hit on the touchdown tick of a bodyless flip and older logs' falling frames read as staggered, so proven flip_up_edge moments go 1 → 18 over 146 train runs; `training/train/select_flips.py` caps flip_up_edge : thrown_fall at the real-game ratio 2:1 (1.85x overall, 1.94x CRAZY, 2.91x step 160, `scratch/l28-game-falls.mjs`), round-robin across runs; `check-flip-partners.mjs` passes |
| L29 | Early reflex blocks against swings removed: the reflex blocks a swing only when its hit box can reach us (distance and depth, frame data) before it ends; no time window. First count today's swing blocks that fail that test (re-checks Neon's 99%) | f0e1a8f0 (12-19: "definitely I recommend removing early reflex blocks against swings"; "you check, yes") | built (12-19, `ts-swing`): `swingReach` in `src/lf2data/frames.mjs` simulates the attacker's remaining swing frames (facing, per-frame travel, held weapon kind-5 hit boxes, `zwidth` default 16, `y/h` vs our `bdy`); `incoming()` in `src/executor/reflex.mjs` uses it when `arena.me` is present (and `carriedTicks` subtracts `BODY_HALF`). Over the 204-game archive (3,303 starts): 0 of 498 swarm-unreachable starts are blocked (`within=6`), 0 of 2,805 swarm-reachable starts are skipped at `horizon=80` (9 looping moves became reachable); `scripts/check-dodge.mjs` adds 5 saved-moment cases (far, height, facing_away, knife whiff, reachable); Woody `weapon4` grip check confirmed `wpoint[0].x` is accurate (whiff at `dx=0` misses past our back, guard decays 135->97, HP regens 430->433) |
| L30 | Out-of-reach pairs for moving specials: first count, in step 160's 40 games, picks of a moving special beyond its reach; a pair family only if common | f0e1a8f0 (12-19: "check the problem first, that is okay"); go 12-19, session 4ac022d8:446 ("My recommendation: go." agreed): counted 1,021 picks, 328 (32%) too far along the floor; the family takes floor distance only (depth is the restored line-up's job) | no |
| L31 | The reach test redone (replaces L24's "cleaned-up offline test"): every answer logged, only reach-decisive asks, another real move's reach as the changed number, direction and out-of-reach pick rate | f0e1a8f0 (12-19: "you could test it better instead of running of just running the same test again") | done (12-19), stopped at 31,964 of 61,580 answers once the verdict was clear (session 4ac022d8:446, "I recommend stopping it now" agreed): `findings.md` F31 |
| L32 | Fact School question "close the distance stops at shooting range", after the Fact School slice merges | f0e1a8f0 (12-19: "I recommend adding it once the fact school work converges") | yes (12-19, ts-factschool merge): close_distance rule rows per fighter and 60 grounded rows, the case not the number (L19) |
Settled 12-19 (f0e1a8f0): L23's late re-ask near touchdown dropped ("I drop it"); answer time (F20) kept as is; the
parked-block release (12-14 list, part 2) is kept as it is, as a harness rule to tune after games (session
4ac022d8, option C: "do it"; `rulings.md`);
enemy move distances stay in the state, ours stay removed.
Decided not to build: marking walk-in wrong on danger pairs (D3 (a)); an extra Defend before plain moves (note 18); the
executor choosing run vs dash attack (note 6); the run in / run out steerings (12-18 "agreed"). D6 (reflect facts) built 12-19 (`1dd5c9d`). Still open: the quiz fact "close the distance stops at shooting range", and the 12-14 list below,
not yet audited against the code.

## Waiting on the owner (12-14)
- **"Answer too old" (Neon 70b53d36, part 1):** clear the pre-reflex answer at a reflex's start (today it masquerades
  as "too old" in 95% of those cases), ask at once when a reflex ends with no answer, raise the stall cap from 250 to
  500 ms with landing picks exempt; option B not needed (it mostly let `punch` drop a block mid-swing). No executor
  bridge (the owner, 12-15: "agreed"). The owner asked for the full history before deciding (12-15).
- **Releasing a block answer held behind a lining-up special (Neon 70b53d36, part 2):** release on any of four signals
  from the state, not only a new `danger` row: a shot on our line or the line we step onto within 18 ticks, ground
  fire on that path, an enemy swing that reaches us within 12 ticks, an enemy throwing at us. Caught 91% of the HP
  lost inside setup holds (step 160 and fair test) against 0-15% for the danger-only check.
- **Landing (Neon 3705da7c):** the 12-05 "jumps twice" was a jump back plus a dash *away* in 37 of 38 cases, because
  the direction key is released before the landing frame and the game dashes along the drift (`src/executor/loop.mjs`
  landing step; checked on `2026-12-05T00-57-11` t863-872). The three bugs are fixed (`e11fdb3`, 12-17: the direction
  held until the dash, landing picks run after a jump attack, a landing pick lasts the whole air time). Teaching: two
  pair families (dash away blocked by the stage edge; dash toward into a hit) plus four Fact School facts; the owner
  12-17: "in". Not built yet.
- **Step 360's new habits (Neon 686b5dbc, F17):** walking into hazards because no active pair ever rules out
  walking in (`field_punishes_walk_in` was retired); jump attack unpenalised for reach and invisibility
  (`melee_out_of_reach` skips it, the invisibility family was retired and its boards never showed the invisibility).
- **Quizzes (F16):** cut the five hint sentences from the live menu; move names that give the answer away: the owner
  wants them de-emphasised, not removed (12-15), options pending; the wrong-answer and printed-number pass is with
  Neon (062e8e44).
- **Answer time (F20):** serving at K = 1 overrides the 12-14 ruling and needs the owner's explicit go; shorter asks.
- **MP pairs for the cheapest ranged special and for Firen and Dennis (F21).**
- **The 6-tick delay A/B** (`19a51c9`): settled 12-19 (L26) - every artificial delay is removed, so there is no delay
  arm to A/B; the reflex reads a shot from its first frame and foresees it from the windup.
- **Early reflex reactions not yet ruled:** swing blocks (Neon: a 6-tick window would remove 99% of them). Rudolf's
  star and Henry's plain arrow: ruled 12-17 (`456d16c`), that ruling undone 12-19 (L26) - no window for any shot.
- The false win (the game reader reads fighters after the match left to the menu); the cheapest-ranged skip; the
  edge get-up balance (31 to 1).
- A data build, once the above are settled (the owner: "when everything is done i'd start the rebuild").

## Before the touch-up is designed (the owner, 12-13)
- Every finding gets a second opinion from Neon ("we would run every finding by neon at so we can see how it would do
  as a 2nd opinion, not now").

## The owner's 23 notes of 12-22 (daaa290f:4370, full text there), state when the session hit its usage limit

- Done: gone own balls out of the ask and out of what the builders write (F32, note 14); quiz answers from one sentence,
  one "none" per no-hit question, landing dash fact (F39, notes 15, 16, 18); wall pairs teach only "don't run at the wall"
  (F34, note 21); grip: a question at every punch a throw can still follow, Rudolf's transform offered as long as a throw
  is (note 1, `4f36a7e`). A trial build with all of it passes `check-data.py` (12-23, `scratch/trial-1222`, not for
  training).
- Open before the next build: `score.mjs` takes every saved game that is not in the split's val or sealed lists, so the
  trial build took 203 of its 2,469 good-move rows and 311 of its 2,629 pairs from the 12-19/20 games of the t9 model
  itself. last-dance.md D4 keeps the model's own play out by default; data-t9 already holds rows from earlier student
  games. The owner decides whether the newest games stay out.
- Waiting for the owner: the hold pairs (`training/build-flips-hold.mjs`, not called by `build-data.sh`).
- Approved, not started: 40 games at K = 1 against 40 at K = 2 (5); more video review (9), first Henry v Freeze
  `2026-12-20T06-32-30`, Rudolf v Louis `06-34-23`, John v Firen `06-35-25`, Woody v Henry `06-37-22`, Firen v John
  `2026-12-19T23-44-25`, Firen v Henry `23-43-26`.
- Waiting for a go: recording start (3), block direction and LouisEX's false hold (23), ground-roll moves (12).
- Hold: five arrows, suggestion only (17); John's field (20): 22 fields split by `scratch/john-fields.mjs`, no change
  before the brainstorm.
- Answered on 12-23: 2, 3, 8, 10, 11, 12, 19, 22, 23.
- The owner's reply of 12-23 (daaa290f:6361): the grab note covers every special out of a hold, not only the transform
  (F41), and asking at each punch is right; the enemy-count pairs are wanted ("great!") and extend to Rudolf's five stars,
  with Rudolf against Rudolf plus clones as the one exception to the no-mirror rule; reviews should use new games played
  on the fixed harness, not the six above. Mirror leftovers in data-t9 to clean: 16 of 2,502 training pairs, 3 of 357
  checking pairs, 3 quiz rows, 1 training row.

## The owner's 22 notes of 12-23 (daaa290f:6720, full text there)

- Done: F42 (notes 1, 7, 10, 13, 21), the t9 games out of the build (17), hold pairs drafted (1, 5), mirror leftovers
  explained (11, F43).
- Waiting for the owner: a look at the hold pairs; how loops stop when the enemy is down (9: "exactly we need to be fixing
  that" against 12-17 "i don't want to" bring the executor stop back, 67c28c78:12).
- Not started: enemy-count pairs for five arrows and five stars.
- The 40 games at K = 1 and 40 at K = 2 come after the new model is trained (22), and so do the video reviews.

## The owner's 15 notes of 12-23, after the overnight games (daaa290f:8857, full text there)

- Built: the before/after page of the harness fixes and the behaviour clips (`scratch/pages-1223/`); the owner judges both.
- Done after the owner's yes (12-23): the hold lesson is de-emphasized. Gone: the draft families `hold_throw_early` and
  `hold_special_early`, the "highest damage" ruling and Rudolf's punch-count quiz question. The MP pairs are two-sided. Four
  games moved to checking (`moved_to_val`), so the draft has 96 training and 44 checking pairs (`scratch/hold-pairs-1223d/`).
  The owner has not seen these yet; they are not in the build.
- Waiting for the owner: the pairs that teach stopping a loop once the enemy is down, and whether the second Attack of the
  leap attack stays pressed for the model.
- Agreed: no pressing of a self-ending move on an enemy who is going down (the lesson, not built yet).
- Agreed: Dennis's free round is not taught. Say "crazy difficulty", never "the hardest".

## The owner's dictation of 12-25 (daaa290f:11166, full text there)

- Order: both review pages updated with the owner's feedback, one more review by the owner, then harness fixes first and
  behaviour after. Pages: `scratch/pages-1223/harness-fixes.html`, `behaviour-problems.html` (`build-1225.mjs`).
- Built: the brake (F45), carry on or stop with block hidden (F47). Neither played live yet.
- Waiting for the owner: the `on_screen` mark (F46), the hold text without ticks (F47), jump and leap attacks at a falling
  enemy (F48), words for the two kinds of move (proposed: drain move, fixed move), and a review by Neon and Sol of
  everything after `b76b559` (the last council, lf2-last-round round 2, 12-20).

## The owner's notes of 12-25, evening (18 notes on two messages, and a dictation on the harness page)

- Done: block direction kept; Louis's pairs in the build (60, not 200); behaviour items moved off the harness page (sections 18-20 of the
  behaviour page); the origin of the off-screen mark (F46) and of the block-with-our-own-balls habit (F49) traced.
- Order: finish and review everything since `b76b559` (Neon and Sol, without the recording and page work), then the behaviour problems.
- Agreed, pairs to be shown first: no jump or leap attack at a falling enemy.
- Waiting for the owner: the drain-move menu; the off-screen mark; how to teach that our own balls are harmless; the hold pairs cut from 96 to
  about 44 (at most 6 per move, without `hold_punch_late`, which repeats `hold_fifth_punch`); a two-sided hold lesson, since the
  only hold pairs in data-t9 (23) rule the punch out.

## The owner's 25 notes of 12-26 (7a6b4e0e:960, full text there)

- Built: the drain menu and the one stop name (`f711030`), the turn out of a block (`b47883d`); 10 games on them, label `t9-fixed-1226`
  (keep these out of the training data: they only check the fixes).
- Drafted, not in the build: `landing_dash_short` (F55), agreed to replace `landing_dash_into_hit`; five-arrow moments from old games (F56). Page: `scratch/pages-1226/drafts.html`.
- Written: `behaviour-stage.md`, for the behaviour session.
- Agreed: the 6 floor stop pairs whose move was still running stay, the other 6 go.
- Not decided: the 90 games ("not sure"); "projectile" for "ball" ("not sure"); the off-screen line in the state ("are we sure we should be removing it?"),
  and with it the walking sentence that still changes with the camera; an answer that waited its turn and lands in a drain move (`loop.mjs`, `deferred`).

## The owner's 11 notes of 12-26, second round (after the ten games)

- To the council (`lf2-touchup-review-2`): both sides of the stop lesson, the 20 landing pairs with where they came from, the 90 games as ordinary games, "projectile" for "ball",
  the walking sentence, and also the pairs we already call wrong or repeated.
- Agreed: five arrows and five stars as pairs plus the quiz; the 90 games unblocked, once the council has looked; the off-screen line back in the state ("yes"), in the next data only.
- Built: our own LouisEX reads "running" in his run; the stop pairs rebuilt from the move's first tick (19 / 3, `scratch/drain-1226`), the floor ones only where the move was still running;
  the fan pairs from every saved game (32 / 10, `scratch/fan-1226`). All drafts.
- No answer yet: waiting answers in a drain move (asked twice; it goes to the council too).

## What the council `lf2-touchup-review-2` said (12-26, two rounds; waits for the owner, nothing below is built)

Full text: `~/.mngr/council/lf2-touchup-review-2/report.md` and `disputes.md`.
- Out: `landing_dash_short`, `landing_dash_into_hit`, "projectile" everywhere, the fixed-move set, all leap pairs, the five-arrow pairs in this build (quiz instead).
- In after repair: `landing_dash_edge` asked 4-6 ticks before landing, zero ground gained, `bad_only`; `drain_stop` with the same enemy, "passed" 80+ behind and the next MP payment read
  from the move's frames; `own_ball` without the 14 that fail the check; hold pairs once per moment (about 24); `falling_enemy_late` without the 4 + 2 that flipped up; the 90 games with 10
  whole games for checking, 2 moments per game per family and at most 20% of a family.
- In: the full walking sentence; waiting answers dropped in a drain move, also after a reflex; `bad_only` block pairs outside the 8%; the extra term off for unlike moments.
- Open: the off-screen line (one in, two out).
- Done: the ten games `t9-fixed-1226` are in `excluded` (`training/split-final.json`).

## Standing list: agreed, not in the data or the game yet (repeat in every update until built)

Drafts wait for the owner's look at `scratch/pages-1225/pairs-to-review.html` (built 12-25 after "go", daaa290f:12445).
1. Our own balls are harmless: 40 draft pairs (`own_ball`, `training/build-flips-timing.mjs`); a quiz question is proposed, not written.
2. No jump or leap attack at a falling enemy: 40 draft pairs (`jump_at_falling`).
3. Stopping a drain move: 22 draft pairs (`drain_stop`), 11 of them from the 90 games of 12-23.
4. Not starting a fixed move on an enemy going down: 19 draft pairs (`fixed_at_falling`), taught, not a harness rule; the council says
   whether they stay (F51).
5. Enemy count for five arrows (Henry) and five stars (Rudolf): 21 draft pairs that only raise the move (`training/build-flips-count.mjs`).
6. Hold specials: 45 draft pairs (`training/build-flips-hold.mjs`, output `scratch/hold-pairs-1225`).
The council on everything after `b76b559` is done (F52): its fixes and open choices wait for the owner. Then the fixes, one full data build,
the behaviour problems, training (own go), new games (own go).
Built 12-25, never played live: the brake (LouisEX included), the drain-move menu and its missed answers, no off-screen mark, the punch text.

## Ground check of 12-26 night: agreed, and where it stands (every Hypermark note since 12-22 read again)

Nothing the owner agreed to was found lost without a trace, but these had slipped out of the updates:
- **Never told to the owner:** the automatic block is held off only from a drain move's repeating frames, not its first ticks (`src/executor/loop.mjs:537` uses `mpLoopFrames`, not `drainFrames`; Seat C, round 2). Not fixed.
- **One-sided pairs** (agreed 12-22 "worthy of a fix"): the check only warns. 30 of the 34 are `falling_enemy_late`; `thrown_fall` 3 and `flip_up_edge` 1 remain after it.
- **Old worktrees** (agreed 12-19): 18 still there. `wt-l30` holds uncommitted work.
- **Draft builders** (`build-flips-timing`, `-count`, `-hold`) are not called by `build-data.sh`: wire them in with the repairs.
- **"Answer too old", 250 to 500 ms** (12-14): never ruled. Answers take about 65 ms now; proposed: close it.
- After the training: 40 games at one pass and 40 at two, video reviews, the off-camera count.
- Ledger rows out of date: L27 (the false win) is built (`src/executor/loop.mjs:409`); L30 was dropped by the council of 12-19.
- Built and not played live: the late-answer drop (`2ace139`), our LouisEX reading "running" (`e8a3af0`).
Still to build, all known: the rebuilt off-screen line with the closing-in lesson, the walking sentence, the stage-edge pairs, stop pairs, own-shot pairs, hold pairs once per moment, five arrows into the build, the 90 games' limits,
the late-shot set, the names, the lower-only block count.

## Built 12-26 night, after the owner's 10 notes (replaces the two standing lists above)

Harness, never played live: a shot our own field stops is left alone, no step back toward a cleared shot, no automatic block in a drain move's first ticks, `on_screen: false` from the real camera, one walking sentence.
Data, in the builders and `build-data.sh`, no full build yet: off camera (`offscreen_no_attack`, `offscreen_close_in`), `own_field_shot`, stage edge at a quarter and 4-6 ticks before landing, stop pairs, own shots, hold pairs once
per moment, five arrows, MP pairs far below the price, explosion raised only within 93, the 90 games' limits, lower-only pairs outside the limits, the extra training term off for unlike moments.
Open: the list of pairs a saved game contradicts; whether running away goes down off camera at every distance or only near the edge; thin checking sets (`own_field_shot` 2, `drain_stop` 3, `own_ball` 5, John's heal 0);
quiz questions for own shots; 18 old worktrees; then the behaviour stage, one full build, the training (own go).

## Council `lf2-final-data` (12-26 night, one round, Neon and Grok; Astra was not available): answered 12-26, 23:19

Full text and fixes: `~/.mngr/council/lf2-final-data/report.md`, `round-1/`. Late-shot set out, a quarter of the dash, off-camera pairs in, `drainFrames` safe, Davis's step traced, model first after the training.
Open: how the off-camera pairs are built, the name for balls and waves, a saved-game check as report or filter, how much of the explosion now.
