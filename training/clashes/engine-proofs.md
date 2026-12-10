# What happens when two things meet: the engine's rules, with a check for each (2026-11-26)

These are the rules that decide what happens when two things meet: balls, thrown weapons, fists, swords and the force
field. Each one comes from the game's code (`px.js`) or its data files, and each has a check you can run. Before
claiming how two things meet, look the rule up here. If a check stops holding, fix the line the same day. Two claims
have been wrong before (Henry's arrow against a ball on 11-25, the arrow against the field on 11-15), and both came
from reading the code without a check.

**What counts as proof (the owner, 2026-11-26):** the code and data come first. Game logs come second: the harness
reads memory about 30 times a second, not in step with the game's tick, so one-tick details in a log can be off
(frame 111, for example, has wait 0 but shows for several ticks because of the hit freeze, T5). Transcripts come last
and can be wrong. A rule here rests on a quote or a data command. The last column only says whether a game or a
transcript agrees: "log" means a log scan you can rerun, and "transcript" means a session says so and it has not been
re-checked.

**How to check.** Run these from `C:/LF2-Remastered`. Both read the game folder and change nothing.
- `python -I jev-harness/training/engine-tools/pxq.py "<quoted code>"` prints every place px.js has that text, with its byte
  offset and the code around it. Each quote below is found exactly once. Search by the quote, not the offset: the
  offset moves if the game updates.
- `python -I jev-harness/training/engine-tools/framechain.py <object> <frame>` prints the frames an object plays from that frame:
  its state, hit box, body box and anything it spawns.
- `python -I jev-harness/training/engine-tools/pxq.py --doc jev-harness/training/clashes/engine-proofs.md` checks every px.js quote in this
  file and fails if any is not found exactly once.
- `python -I jev-harness/training/engine-tools/hold_timer.py` works out the neck hold from the code's timer and each fighter's
  catching frames (H1-H3).

The words in the rules: the object being hit is the victim, and the object doing the hitting is the hitter. `Ts` is
the frame the object goes to next. A ball's state is its kind: 3000 normal, 3005 ball-breaker, 3006 piercing.

## Words (what the owner and the harness mean)

| Word in our text | Game state | Objects | Owner's own words |
|---|---|---|---|
| normal ball | 3000 | every base ball: Davis 207, Dennis 205 and his chasing blast 215, Woody 206, Deep 203, John 200, Jack 216, Firen 210 (fire), Freeze 209 (ice) | "regular ball", "regular projectile" |
| piercing ball | 3006 | Henry's super arrow (208), John's energy disk (214) | "the special arrow", "goes through regular projectiles". **On 11-25 the owner also called the special arrow a "ball-breaker" (4th message, note 1); in our text that name belongs to 3005.** |
| ball-breaker | 3005 | the wind from Henry's dragon_palm and Louis's phoenix palm (204, frames 0-3 and 53) | the owner has said "ball-breaker" for both 3005 and 3006. Kept as the 3005 name on 10-20 ("keep ball-breaker for that kind", 62dccc91:8656) |
| thrown weapon | type 1, flying in state 1002 | Henry's plain arrow and his multiple shot (201), Rudolf's ninja stars (202), a thrown knife or stick | "plain arrow", "shuriken", "star" |

So when the owner says ball-breaker about Henry's arrow, read it as piercing ball. On 10-20 the Henry, Louis and
Freeze list given for ball-breakers (62dccc91:8435) was wrong, and is replaced by the data below.

## How one tick resolves

| # | Rule | Quote to search (px.js) | Checked in a game? |
|---|---|---|---|
| T1 | Every pair is tested both ways (A's hit box on B's body box, and B's on A's) before anything resolves | `XNl6(e,t,s)&&ZLbB(e,t,s),t=h,s=i,XNl6(e,t,s))&&ZLbB(e,t,s)` | no |
| T2 | Fighters' hits resolve first, then every other object's hits, in slot order | `0==a.Je[J].e0.type)&&IgUc(a,J)` then `a.We[J]&&0<a.Je[J].e0.type&&IgUc(a,J)` | no |
| T3 | Once an object has been hit (`w3` set), its own hit on a fighter that tick is skipped. So when a fist meets a ball or arrow on the same tick, the fist wins and the fighter takes nothing | `if(0<t.Je[s].w3&&0==t.Je[i].e0.type)return` | no |
| T4 | `we(a,n)` is a random number from 0 to n-1, not a frame number: `Ts=t.we(238,16)` means a random frame 0-15 | `we(e,t){return t<=0?0:` (the game class `Sh7E`'s only `we`) | no |
| T5 | Order inside one tick (`function VuC1`): keys are read (`a.Je[J].ig(a)`), hits are found and resolved (T1-T2), the neck hold's timer runs (`for(ALJM(a),Rqv3(a)`), then each object's frame update (`a.Je[J].q3(a,J)`). Last, the per-tick hit marks are cleared (`j3(){this.L3=1e3,this.I3=1e3,this.T3=1e3,this.M3=0,this.w3=0}`). The frame update counts `waiting` up and moves on once it passes the frame's wait (`this.waiting>this.e0.f[this.Ts].wait`). So a frame entered by a key or a hit, both before the update, shows for `wait` ticks, and a frame reached by `next` shows for wait+1. A fighter in hit freeze (`s3` not 0) skips the update entirely, so its frame, its guard decay and its hit cooldown all pause (`q3(e,t){if((0==this.s3\|\|3==this.e0.type)&&(0<this.y3&&this.y3--`). Balls never freeze | quotes in the cell | log: the block shows 12 ticks (frame 110, wait 12) in 83 of 108 blocks |

## Balls

| # | Rule | Quote / data | Checked in a game? |
|---|---|---|---|
| B1 | A normal ball that hits anything (a fighter, a weapon, a ball) goes to frame 10 and stops. The one exception: Freeze's ice ball hitting a ball it turns to ice | `(t.Je[s].Ts=10,t.Je[s].waiting=0,t.Je[s].Cs=0,t.Je[s].vs=`; for the exception, the `209==t.Je[s].e0.id&&(200==t.Je[i].e0.id` just before it | yes, every ball that hits |
| B2 | A ball that is hit gets past this gate only if it is not a ball-breaker, and it is either not piercing or the hitter is a ball-breaker. So a normal ball loses to anything, a piercing ball loses only to a ball-breaker, and a ball-breaker never loses here | `3005!=t.Je[i].e0.f[t.Je[i].Ts].state&&(3006!=t.Je[i].e0.f[t.Je[i].Ts].state\|\|3005==t.Je[s].e0.f[t.Je[s].Ts].state)` | partly: normal against normal, ice against fire |
| B3 | Once past B2: hit by a fighter or a held weapon, with a hit box whose effect is not fire (2 or 20), the ball goes to frame 30 (sent back). Hit by anything else, it goes to frame 20 (destroyed) | `(0==t.Je[s].e0.type\|\|t.Je[s].dh<0)&&2!=d.effect&&20!=d.effect` | yes: punches send balls back (Woody v John `22-48-13` tick 955, turning_kick) |
| B4 | **Two ball-breakers, or two piercing balls, both go to frame 20: both vanish** | `3005==t.Je[i].e0.f[t.Je[i].Ts].state&&3005==t.Je[s].e0.f[t.Je[s].Ts].state\|\|3006==t.Je[i].e0.f[t.Je[i].Ts].state&&3006==t.Je[s].e0.f[t.Je[s].Ts].state` | no game. **The owner (11-27): the code is enough, no test** ("running a deterministic check for this would be redundant"; teach it). Frame 20 of each is a puff with no box (state 3002): `framechain.py henry_wind 20`, `henry_arrow2 20`, `john_biscuit 20`. Henry's wind (frames 0-3) and Louis's (frame 53, then 1-3) are 3005 on every live frame, so Louis's phoenix palm against Henry's dragon_palm vanishes both |
| B5 | Whether a ball sent to frame 30 comes back depends on its own frames. For John 200, Dennis 205, Woody 206, Davis 207, Freeze 209, Firen 210 and Jack 216, frame 31 spawns a live copy facing back, at a flying frame (Davis at action 7, Woody at 90, the rest at 0), and the original ends. **Deep's energy blast (203) and Henry's super arrow (208) spawn nothing and are removed (frames 30-33/34, then `next 1000`).** Dennis's chasing blast (215) spawns only a puff (action 20, "hit") and goes back to its own flying frames on the hitter's side, steering again. John's energy disk (214) turns round itself (frame 30 is 3006 with dvx -14) | `framechain.py <ball> 30` for each, e.g. `framechain.py deep_ball 30`, `framechain.py dennis_chase 30` | no scripted test |
| B6 | Freeze's ice blast (209) hitting John's, Deep's, Dennis's (his energy blast and his chasing blast, 215), Woody's, Davis's or Jack's ball turns that ball into an ice ball on Freeze's side, which flies back at its thrower (frame 40, then 31 spawns 209 facing back). **The ice ball itself flies on.** B1's line reads `3e3!=t.Je[s].e0.f[t.Je[s].Ts].state\|\|0!=t.Je[i].e0.type&&209==t.Je[s].e0.id&&(` (the hitter is not a normal ball, or it is the ice ball hitting a ball on the list), then the list, then the stop to frame 10. The stop on the right is skipped for exactly this case, and nothing else in the hit code stops it. Those 7 balls cannot hit an ice ball at all, so there is no trade | turning: `framechain.py freeze_ball 40`; cannot hit it: `\|\|209!=e.Je[s].e0.id\|\|9==S.kind` (ZLbB) | **yes, 11-27.** A scripted Freeze v Davis test at 400 apart (`jev-harness/scratch/clashrig.mjs --foe-frame 240 --keys D,F,A --pin-foe`): in 4 of 4 clean runs Davis's balls turned to ice and flew back at him, and Freeze's own ice blast flew on and reached Davis. The owner watched it: "i've seen the freeze ball take over". Fact School and the enemy text teach the turn, and the enemy text now says the ice flies on (`enemykit.mjs:114`) |
| B7 | Ice against fire: Firen's fire ball (210) is not on that list, so the two are normal against normal. Each destroys the other (B1 and B3) | B6 list; B1; B3 | owner: "they cancel each other equally" (11-25) |

## Thrown weapons (Henry's plain arrow, his multiple shot, Rudolf's ninja stars)

| # | Rule | Quote / data | Checked in a game? |
|---|---|---|---|
| W1 | They fly in frames 40-55 (the volley: 140-155) in state 1002, with a hit box and a body box, so they hit and can be hit | `framechain.py henry_arrow1 40`, `framechain.py rudolf_weapon 40` | yes |
| W2 | A flying weapon whose hit lands on anything is knocked out of the air: it goes to a random frame 0-15 ("in the sky", state 1000, no hit box) and falls | `1002==t.Je[s].e0.f[t.Je[s].Ts].state&&(t.Je[s].Ts=t.we(238,16)`; `framechain.py henry_arrow1 0` | yes for the field (W5) |
| W3 | A weapon that is hit is knocked out of the air the same way and joins the hitter's side. It is never destroyed: the arrow and the star have 1000 weapon HP | `1==t.Je[i].e0.type&&(t.Je[i].w3=1,t.Je[i].Ts=t.we(239,16)`; `weapon_hp 1000` in both data files | yes for the field |
| W4 | **A ball against a plain arrow or star: both stop.** A normal ball is destroyed (B1, or B3's frame 20), and the weapon is knocked out of the air (W2 or W3), whichever box touches first. **A piercing ball or ball-breaker goes on:** it knocks the weapon out of the air and passes B2. This is why Henry's super arrow goes through arrows and stars, and why Deep's blast stops one arrow and does not go on to hit Henry | W2, W3, B1, B2 | **no**. 11-25: owner says both cancel. The log scan that said they pass through is withdrawn (open-issues #3). Scripted test: Deep's blast fired into one arrow |
| W5 | **John's force field against a flying weapon:** its kind-9 box acts as a normal hit on anything flying in state 1002, so the weapon is knocked out of the air (W3) and falls harmless on John's side. It is not sent back | `9!=d.kind\|\|0!=t.Je[i].e0.type&&1002!=t.Je[i].e0.f[t.Je[i].Ts].state` | transcript: an 11-15 scripted test, an arrow into a standing field "flipped side, dropped and landed 13 in front of Henry" (24b64f93:14095), and a star (run `2026-11-14T23-24-05`); not re-checked |
| W6 | A fist or a held weapon on a flying arrow: the arrow is knocked out of the air (W3). By T2 and T3, if both boxes touch on the same tick, the arrow's hit on that fighter is skipped | W3, T2, T3 | no |
| W7 | Henry's plain arrow is removed once it hits a fighter | `201==t.Je[s].e0.id&&0==t.Je[i].e0.type&&(t.We[s]=!1)` | yes |

## John's force field against balls

| # | Rule | Quote / data | Checked in a game? |
|---|---|---|---|
| F1 | A ball that is not a ball-breaker goes to frame 30 and joins John's side. The field's branch has no class gate, so piercing balls reach it too. What comes back follows B5: normal balls come back, except **Deep's energy blast, which vanishes**; **Henry's super arrow vanishes**; the energy disk comes back. The field's kind-9 box is not held back by side either, so John's own energy blast thrown through his own field is turned round too (harmless to John) | `3005!=t.Je[i].e0.f[t.Je[i].Ts].state?(t.Je[s].s3=-3`; B5; side: the ZLbB team test lists kind 9 only against fighters | transcript: a normal ball sent back (24b64f93:14095); not re-checked. John's own energy blast: no |
| F2 | A ball-breaker goes to frame 40 and vanishes (no hit box) | `(t.Je[s].s3=-3,t.Je[i].w3=1,t.Je[i].Ts=40)`; `framechain.py henry_wind 40` | transcript only (24b64f93:13820) |
| F3 | A fighter that walks into the field is hit (40, fall 70; a block stops it, as bdefend is 0), and the field's HP goes to 0. A ball whose HP is 0 goes to its `hit_d` frame (`3==this.e0.type&&0<this.e0.f[this.Ts].pn&&(this.qe=this.qe-this.e0.f[this.Ts].pn,this.qe<=0)&&(this.qe=0,this.Ts=this.e0.f[this.Ts].mn)`; `pn` is hit_a, `mn` is hit_d). The field's frames have hit_a 3 and hit_d 67, so it plays 67-69 and is removed. hit_a 3 also drains it while it stands | `(d.kind=0)==t.Je[i].e0.type&&(t.Je[s].qe=0)`; `framechain.py john_ball 60`, `framechain.py john_ball 67` | transcript (24b64f93:13820); the code settles it |
| F4 | The field has no body box, so nothing can hit it | `framechain.py john_ball 60` (body no) | n/a |

## Fists, swords and Freeze

| # | Rule | Quote / data | Checked in a game? |
|---|---|---|---|
| M1 | Any fighter's hit box with a non-fire effect (0, 1, 3 or 4) sends a normal ball back (B3). It cannot touch a piercing ball or ball-breaker (B2), so those hit the fighter; most knock down (fall 70), but the wind's later phases do not (fall 60, 40, 20: "Hits that change") | B2, B3; `fall 70` in henry_arrow2, henry_wind f0 and john_biscuit | normal balls: yes. Strong balls knocking the fighter down: owner's reading (11-25), not counted |
| M2 | **A held weapon's swing does the same as a fist** (B3: `dh<0` is a held object) | B3 quote | no |
| M2b | A held weapon swings with kind-5 boxes in its held frames (20-, state 1001). Those take the hit values of the weapon's strength list entry that the holder's frame names (ice sword: effect 3) | `framechain.py weapon7 0 --all`; `weapon7-r.txt` `<wsl` | no |
| M3 | **Freeze's fists and his held ice sword turn John's, Deep's, Dennis's (the chaser too, 215: it comes back as an ice ball and no longer homes; sol 12-02), Woody's, Davis's and Jack's balls to ice and send them back** (frame 30, then 31 spawns an ice ball facing back, on Freeze's side). They do not just turn them to ice. Firen's ball is sent back as a fire ball | fists: `8==t.Je[s].e0.id&&(200==t.Je[i].e0.id`; sword: `213==t.Je[s].e0.id&&(200==t.Je[i].e0.id`; `framechain.py freeze_ball 30` | no |
| M5 | Plain Attack is not a fist for Henry or Rudolf: Henry's punch frames (60, 65) shoot an arrow, and Rudolf's (60, 65) throw a star. Their melee attacks with fist-type boxes are the super punch, run attack and dash attack, plus Rudolf's jump attack and leap_attack special | `framechain.py henry 60`, `framechain.py rudolf 60`; `build/_profiles.json` kinds | no |
| M6 | These melee specials carry kind-0 boxes with effect 0, 1 or 4, so they send a normal ball back (B3): Woody turning_kick, Davis many_punch and dragon_punch, Dennis many_foot and whirlwind_kick, Deep strike and dash_sword, Louis shadowless_kick, Rudolf leap_attack. Effect-4 boxes touch only balls, never fighters (ZLbB `0==S.kind&&4==S.effect&&0==e.Je[s].e0.type`), so they are made to send balls back | `framechain.py <fighter> <entry>`, entries in `build/_profiles.json` | log: turning_kick (Woody v John `22-48-13` tick 955) |
| M4 | Fire hit boxes with effect 2 (Firen's run) and 21 (the flame object of his breath and blast, frames 1-9) destroy a normal ball instead of sending it back. Effect 20 (the ground fire left by the run, frame 52) never touches a ball. Fire passes piercing balls and ball-breakers (B2). The flame has no body box, so nothing hits it | B3; `0==S.kind&&20==S.effect&&(0!=e.Je[s].e0.type` (ZLbB); `framechain.py firen_flame 0 --all` | run against a normal ball: logs |

## Blocking and the guard meter

| # | Rule | Quote / data | Agrees? |
|---|---|---|---|
| G1 | A hit on a fighter in state 7 (the block, frames 110-111) is blocked, unless its bdefend is over 60, or it comes from behind (the hitter faces the same way as the victim and its dvx is 0 or more), or the victim's HP is 0 | `7!=T.state\|\|60<d.Uo\|\|t.Je[s].As==t.Je[i].As&&0<=d.To` | log |
| G2 | A blocked hit adds its bdefend to the guard meter (`t.Je[i].h3+=d.Uo`), and the guard breaks into frame 112 (state 8) once the meter is over 30 (`0==t.Je[i].y?(30<t.Je[i].h3&&7==T.state?t.Je[i].Ts=112`). The meter falls 1 a tick, but not during hit freeze (`0<this.h3&&this.h3--`, T5). A hit that lands sets it to 45 (`(t.Je[i].h3=45`) | quotes in the cell | log: against the fire run, 16 → 15..11 → 27 → 30 → 31 → broken (`2026-11-18T22-56-19` ticks 583-603) |
| G3 | A broken guard (state 8) is always hit: state 8 is in the list of states a hit always lands on | `100==d.Uo\|\|8==T.state` | log |
| G4 | **The block starts from a key only when Defend is held, Defend was freshly pressed within the last 5 ticks, and the block cooldown is 0** (`0<this.Ks&&0==this.d3&&0<this.c3&&!this.m3`; the fresh press sets `0==this.js&&0<this.Ks&&(this.c3=5`). The cooldown is set to 3 while the fighter is in frame 110 or 114 (`110!=this.Ts&&114!=this.Ts\|\|(this.d3=3)`) and falls 1 a tick when keys are read (`0<this.d3&&this.d3--`). So **a block raised by a key lasts 12 ticks** (frame 110, wait 12, entered before the frame update, T5), and **the next block can start 2 ticks after it ends**. A blocked hit restarts the pose through 111, which reaches 110 by `next`, so that pose lasts 13 ticks plus the hit freeze. **Holding Defend does not keep the block up:** `js` is the last tick's Defend (the key copy, `i.Je[h].js=i.Je[h].Ks`), so a held key counts as a fresh press on its first tick only, `c3` runs out 5 ticks later, and when frame 110 ends the fighter stands unguarded until Defend is let go and pressed again | quotes in the cell | log: 12 ticks in 83 of 108 blocks; re-block 2 ticks after in 25 of 36 (`block_length.py`). Held key: transcript, "Henry's block ended and he stood up with Defend still held, so no new block started" (62dccc91:10480, 10-20), not re-checked |
| G6 | **A blocked hit that breaks the guard is still blocked.** A blocked hit takes a tenth of its damage (`c=Math.floor(g/10)`) and knocks nothing down; the guard breaks only after it (`30<t.Je[i].h3&&7==T.state?t.Je[i].Ts=112`), into frames 112-114 (state 8, wait 2 each, so about 6 ticks plus the hit freeze). So "breaks any guard" (bdefend 31-60) means the block takes that hit at a tenth and then stands open for a moment; only bdefend over 60 goes through the block (G1). Example, Louis's rush kick (shadowless_kick, frames 250-257): four kicks of 20 (bdefend 5) and a last kick of 30 (bdefend 60, fall 70). Unblocked: 110 and a knock-down. Blocked: 11, no knock-down, the guard broken as Louis recovers (frame 258, then 115, about 8 ticks). A hit with no bdefend in the data adds 0 (`xo=0;Uo=0;Yo=0`, the hit box's defaults; only Firen 71, Rudolf 71, 72, 86, 87 and Woody 81 have none); the harness reads such a hit as 16 (`reflex.mjs` `bdefendOf`, `found ? most : 16`) | quotes; `framechain.py louis 250`, `framechain.py louis 112` | log: Freeze v Louis `2026-11-25T23-31-40`, guard broken at 888-889 by the last kick, Freeze fell at 897 (open-issues #5) |
| G5 | **Ground fire (Firen's run trail, firen_flame frame 52: kind 0, effect 20, dvx -1, bdefend 3) is blocked like any other hit (G1)**: it is not over 60, and with dvx -1 it never counts as "from behind". Each blocked touch adds 3 to the guard. This contradicted our old text "a block does not stop it" (`enemykit.mjs` `groundFireText`, Fact School `ground_fire_block`); both say a block takes it since jev-harness 4487357 (the kit) and neon-plan 9fc991e (Fact School), 12-01. That text came from an 11-19 log count (8 of 10 burns began while blocking, comment in `reflex.mjs` from `d18e5db`), not from the code | `framechain.py firen_flame 52`; G1 quote | log: the +3 steps land while the fighter shows frame 111 (blocked); the burn comes after the guard breaks (open-issues #4) |

## The neck hold

| # | Rule | Quote / data | Agrees? |
|---|---|---|---|
| H1 | A catch sets the catcher's timer to 300 (`t.Je[s].qu=i,t.Je[i].t3=s,t.Je[s].i3=300`). Every tick (ALJM) it loses the current catching frame's `decrease`, and only on a frame whose decrease is negative (121, the idle grip) does a timer under 0 end the hold (`h.nn<0&&(e.Je[t].i3+=h.nn,e.Je[t].i3<0)`). A punch never ends the hold by itself: the release comes on the idle grip after it | quotes; `decrease` in frames 120-123 | log: 5 punches in 116 of 119 holds (`options.mjs:811`) |
| H2 | On frame 121, Attack with no left or right starts a punch (aaction 122, `n.Qo`). A direction plus Attack throws (taction, `n.Ko`: frame 232; the thrown fighter takes throwinjury 30 on landing). Both need Attack held and pressed within 5 ticks (`(this.r3=5`) | ALJM, `"aaction"==i[t]){t++,n.Qo=` | log |
| H3 | **How many punches fit depends on how fast each punch is pressed.** Pressing on the grip's first tick: 6 punches for Deep, John, Henry, Rudolf, Louis, Firen and Freeze (a punch costs the timer 47), or 5 for Davis, Dennis and Woody (50); those seven can still throw after the 5th (5 × 15 + 30 = 105), and Davis, Dennis and Woody after at most the 4th. With 1 extra tick on the grip per punch: 5 punches, and a throw is possible after the 4th at most (4 × 15 + 30 = 90). With 2 extra ticks: 4 punches and no throw after the 4th. So "the 5th punch ends the hold" holds only at the harness's current key timing | `python -I training/engine-tools/hold_timer.py` | log: the harness's punches leave about 1 extra tick (Davis v Firen `2026-11-25T22-50-26` ticks 1161-1175) |

## Spawned objects that are not what their state suggests

| # | Fact | Check |
|---|---|---|
| S1 | **Freeze's icicle is not a ball-breaker.** Its object starts at frame 100 (the "column_mother"). Frames 101-103 are state 3005, but they have no hit box and no body box, so they cannot meet anything: a pair is tested only over the hitter's hit boxes and the victim's body boxes (ZLbB, `c<i.Tn;c++)for(S=i.In[c],p=0;`, then `p<h.Xn`). They only spawn the columns (frames 0, 50, 60), which are state 15 and then 3000. Any ball breaks a column (B2). The column's own hit destroys a normal ball and is passed by piercing balls and ball-breakers. Re-checked 11-27 over every frame: 101-103 are the object's only 3005 frames. **Against things in flight (the owner asked 11-27 whether the column freezes them):** it does not freeze them, but it stops them. Frames 0-3 (state 15) carry a freeze hit (kind 0, effect 30). Effect 30 freezes only fighters, so a normal ball it touches is destroyed (B3: the hitter is not a fighter) and an arrow or star is knocked out of the air (W3). Frames 4-5 (state 3000, body box, frame 5 waits 175 ticks) are a standing column: a normal ball that hits it stops (B1) and breaks it (B3), and an arrow or star that hits it falls (W2). So a column between Freeze and a thrower blocks one normal ball, arrow or star. Piercing balls and ball-breakers pass it and break it (B2). **Nothing but a fighter is ever frozen (re-checked 11-27):** px.js has two freeze sites, and both test for a fighter. The hit's freeze is `3!=d.effect&&30!=d.effect\|\|0!=t.Je[i].e0.type` (then `Ts=200`, the frozen frame). The whirlwind's kind 16 sits inside `if(0==t.Je[i].e0.type){if(16==d.kind)`. No ball or weapon data file has a frame 200. So the column cannot trap an object the way it traps a fighter. One thing is not settled: the standing column's kind-14 box (frames 4-5) sets the "wall" flags (`$s`, `sh`, `fh`, `gh`) on what it touches, and the code may not stop that for objects. Whether those flags stop a ball's flight is not traced. Code reading only: no game has tested it | `framechain.py freeze_column 0 --all`, `framechain.py freeze_column 50` |
| S2 | Woody's tiger_dash spawns the wind object at action 20 ("hit", state 3002, no hit box): a puff, not a ball-breaker | `framechain.py henry_wind 20`; `woody-r.txt:1344` |
| S1a | **Freeze's whirlwind can hit an already frozen fighter:** on contact, its kind 16 subtracts the hit's injury and sets the fighter to frame 200 with waiting zero, starting the ice frames again. The whirlwind has injury 75; collision and hit-rest still apply. This is a code reading, not a game test. | `if(16==d.kind){let e=d.Yo`; `t.Je[i].Ts=200,t.Je[i].waiting=0,PCo6(t,t.Je[i].x,14),0<d.Ao`; freeze_column frame 170 |
| S3 | Rudolf's transform and invisibility spawn the wind object at actions 60 and 70: smoke (state 3001, no hit box). Rudolf has no ball-breaker | `framechain.py henry_wind 60`; `rudolf-r.txt:1309,1341,1407,1630` |
| S4 | Henry's dragon_palm spawns the live wind at action 0 (frame 240) and a puff behind him at action 20 (frame 239). **Louis's phoenix_palm spawns two live winds, one in front (action 50, frame 238) and one behind (action 51 facing back, frame 239)**, and both reach frame 53 (3005). His transform does the same (frames 304 and 320) | `henry-r.txt` frames 239-240; `louis-r.txt:1251,1260,1564,1667`; `framechain.py henry_wind 51` |
| S5 | Henry's wind lives about 15 ticks (frames 0-3, waits 4, 3, 2, 2) and weakens each frame: damage 80, 55, 20, 5. It is a short gust, not a ball that flies until it hits. The owner sees it as an attack of its own, like Firen's explosion (11-25) | `framechain.py henry_wind 0` |

## Against Firen's fire run (the owner, 11-27: pick the special that counters it, for every fighter)

| # | Rule | Quote / data | Checked in a game? |
|---|---|---|---|
| R1 | The run is frames 255-261 (state 19, body box). From frame 257 its hit box is fire (kind 0, effect 2: 45 damage, fall 70, bdefend 16, vrest 10). A touch that lands knocks the fighter down and sets it burning (effect 2 sends a fighter to frame 203) and the run goes on; it lays ground fire behind (G5) | `framechain.py firen 255`; `2==d.effect\|\|21==d.effect\|\|22==d.effect\|\|20==d.effect&&18!=t.Je[i].e0.f[t.Je[i].ku].state` | log (open-issues #4) |
| R2 | **Any hit that lands on Firen ends the run.** A landed hit on a fighter always moves it to a hurt frame (220, 222, 224 or 226 by its fall meter) or a fall, which leaves the run's frames. State 19 is neither a block (G1) nor an armour state, so nothing in the gate turns the hit away. Firen can start a new run after, for its MP (75, then the loop's cost) | `40<t.Je[i].Xo&&3!=t.Je[i].e0.type?(t.Je[i].Ts=226`; `t.Je[i].Ts=220,t.Je[i].Xo=20` | no |
| R3 | **A piercing ball or a ball-breaker lands on a running Firen whenever its live box touches his body.** The fire's box cannot change it (B2) and does not mark it as hit (`w3` is set only inside B2's branch), so its own hit on Firen still resolves that tick (T3 does not skip it). Henry's super arrow: 50, fall 70, a knock-down anywhere along its flight, and it flies on. Henry's wind: frame 0 (its first 4 ticks) 80, fall 70, a knock-down; frame 1 (fall 60) dizzies a fresh Firen and frames 2-3 (fall 40, 20) stagger him, which still ends the run (R2; the ladder @903666: the meter adds the fall, over 60 knocks down, over 40 dizzies, over 0 staggers). Louis's wind: 60, fall 70, then the same weaker frames. John's energy disk is piercing too | B2; T3; `framechain.py henry_arrow2 0`, `framechain.py henry_wind 0` | no. Owner's question 11-27: the super arrow and the dragon_palm both win by the code; the arrow knocks him down at any range, the wind only close |
| R4 | **A normal ball or a thrown weapon loses when the fire's box touches it first or on the same tick:** fighters' hits resolve first (T2), the fire destroys the ball (B3, effect 2 sends it to frame 20) or knocks the weapon out of the air (W3), and that marks it, so its own hit on Firen that tick is skipped (T3). It lands only if its box reaches Firen's body a tick before his fire reaches it, which depends on the boxes | B3, W3, T2, T3 | log: normal balls destroyed by the run; the tick order not traced |
| R5 | **John's force field stops the run:** Firen running into it is hit like any fighter (F3: 40, fall 70), so he goes down and the field is spent. His fire cannot touch the field (no body box, F4) | F3, F4 | no |
| R6 | **Melee against the run is a trade.** Between two fighters no hit is skipped (T3 skips a hitter's hit only once the hitter carries the hit mark `w3`, and only balls and weapons get that mark), so both hits land: ours ends the run (R2), his knocks us down and burns us (R1) | T3; the `w3=1` sets are all on type 1, 2, 3, 4 and 6 objects | no |

Per fighter, from R3 and R5 (MP from `build/_profiles.json`): **Henry** super arrow (200), dragon_palm (150, close); **Louis** phoenix_palm (150, close; one wind each way, S4), and below 150 HP his transform (frames 300-320 spawn the same two winds, S4) into **LouisEX**, whose air_push (D>A, 100 MP, frames 260-264) spawns Henry's wind at action 0 (frame 0: 80 damage, fall 70, close; `framechain.py louisEX 260`); **John** energy shield in the run's path (100), energy disk (250). **Deep, Dennis, Woody, Davis, Freeze, Firen and Rudolf** have no special that passes the fire: their balls and Rudolf's star fall under R4, their melee specials under R6, and what is left is leaving the run's line or a teleport (Woody, Rudolf's invisibility). Woody's jump into a knee (the owner, 11-27) is not settled. The hit test checks height (ZLbB `J-d<f&&d-J<n`), and the run's fire box covers heights 16-86 of Firen's frame (`firen-r.txt` frame 257). A knee that lands from above while Woody's body is clear of that box would end the run with no trade (R2). Lower down, it is a trade (R6). This needs a scripted test. Freeze's ice column is unsettled: the fire destroys a column it touches (B3), and a column that touches Firen first freezes him (effect 30). No game has tested any R row. The owner's observation (11-27) that a plain arrow "knocks him backward a little, but he still is coming for you" fits R2 if the computer Firen starts the run again at once; not checked.

## Hits that change with time or distance (the owner, 11-27: "study ... moves that go weaker by time or range or blast radius")

From the data, `python -I training/engine-tools/weakening.py` follows each spawned object's frames and prints where its
hit changes. Ticks count from the spawn, and distance is ticks times dvx. The hit's fall is added to the target's fall meter
(0 counts as 20): over 60 knocks down, over 40 dizzies, otherwise it staggers (ladder @903666; corrected 12-02). For the 10 taught fighters:

| Object (who) | Ticks | Hit | Note |
|---|---|---|---|
| Wind from frame 0 (Henry's dragon_palm, LouisEX's air_push) | 0-4 / 5-8 / 9-11 / 12-14 | 80 fall 70 guard 60 / 55 fall 60 guard 36 / 20 fall 40 guard 16 / 5 fall 20 guard 16 (`_res_data/henry_wind-r.txt:13-35`) | dvx 55; the move tables' falloff: knock-down to about 220, then 55 to 385, 20 to 495, 5 to 605 |
| Wind from frame 53 (Louis's phoenix_palm and transform) | 0-2 / 3-6 / 7-9 / 10-12 | 60 fall 70 guard 60 / then as frames 1-3 above (`henry_wind-r.txt:149-166`) | knock-down to about 110 |
| Dennis's chaser | 0-2 / 3-18 | 65 / 40, fall 70 throughout | knocks down all the way |
| Rudolf's star | 0-1 / 2-15 | 25 / 22, fall 20 | always a stagger |

No other taught fighter's object changes along its flight. Firen's inferno and explosion, and Freeze's whirlwind, hit
the same anywhere in their area (`build/_profiles.json` `falloff` has one step). Freeze's columns hit 60 (the three
from frames 0, 50, 60) and 40 (frame 70); each column's hit stays the same.
**Not covered yet:** a fighter's own multi-hit moves (rushes, whirlwind kicks), whose hits differ hit by hit
(open-issues #5). Non-taught objects also change (Firzen's ball 135 to 26 after 2 ticks; Julian's ball2 turns from
piercing to normal), but the chain stops at a loop, so those were not followed in full. What the asks say about
range today (`options.mjs:577-589` phased damage, `options.mjs:732-734` raw fall): for the winds (dragon_palm / phoenix_palm), the damage by distance ("Damage drops with distance:
80 within about 220, 55 to about 385, ...") and the damage at the enemy's distance now, plus each hit's raw fall ("Fall N",
`options.mjs:732-734`). Whether Dennis's chaser (65 for its first 3 ticks, then 40) and Rudolf's star (25, then 22) menus
still read "does the same damage at any distance" needs a fresh check.
For the council: how to state the knock-down range as a fact for each of these.

## What each class does against each, from the rules above

The row is ours and the column is theirs. "Both" means both stop. Rules in brackets.

| ours \ theirs | normal ball | piercing ball | ball-breaker | thrown weapon | ice column | flame |
|---|---|---|---|---|---|---|
| normal ball | both (B1, B3); an ice ball against the B6 list carries on and theirs comes back as ice | ours stops, theirs goes on (B1, B2) | ours stops (B1, B2) | both (W4) | both (B1, S1) | ours burns (M4) |
| piercing ball | theirs stops, ours goes on (B2) | both (B4) | ours stops (B2) | it falls, ours goes on (W4) | the column breaks, ours goes on | ours passes through (B2, M4) |
| ball-breaker | theirs stops (B2) | theirs stops (B2) | both (B4) | it falls, ours goes on (W4) | the column breaks, ours goes on | ours passes through (B2, M4) |
| thrown weapon | both (W4) | ours falls, theirs goes on | ours falls | both fall (W2) | both | ours falls |
| fist, kick or swing | sent back, or vanishes for Deep's (B3, B5); Freeze: back as ice (M3) | it hits you (M1) | it hits you (M1) | it falls (W6) | the column breaks | burns you |
| force field | sent back; Deep's energy blast vanishes (F1) | energy disk sent back; super arrow vanishes (F1) | vanishes (F2) | falls (W5) | breaks (F1; its frame 30 ends it) | no contact |
