# split-findings.py: one-off of 12-27. Moves the archived findings (FINAL list of proposal.md) to training/archive/docs/findings-archived.md
# in full, and leaves one line each in training/touchup/findings.md. F20 stays whole too: no code or ruling holds its times.
import re
KEEP={'F4','F20','F27','F31','F34','F36','F39','F40','F46','F47','F48','F49','F51','F53','F54','F55','F58','F60','F61','F62','F63','F64','F65'}
SRC='training/touchup/findings.md';DST='training/archive/docs/findings-archived.md'
LINES=r'''
F1|Guard breaks rose from 0.5 to 9.5 a game and over half the HP lost followed one: step 160 stood in front of far more volleys.|`rulings.md` "Move away from constant blocking"; count again with `touchup/tools/guard-breaks.mjs`
F2|A pending answer was thrown away after every reflex, so he stood idle while the next hits landed.|fixed `97e805f`: only a reflex's start or a knockdown drops it (`createInvalidationCounter` in `src/executor/loop.mjs`, `scripts/check-menu-dispatch.mjs`)
F3|Block went from 0% to 45% of picks, two thirds with nothing being swung.|cause in F4 and F65; `behaviour-stage.md` section 4
F5|A quarter of attack attempts were cancelled by a newer answer before they started.|`SETUP_HOLD_TICKS` in `src/executor/loop.mjs`; `loop.attackReceipts` in each manifest
F6|The old refusal to block a guard-breaking hit almost never fired (2 moments in 25 games), so it is not what the 12-05 model did better.|`rulings.md` "The automatic block"
F7|The reflex answered an enemy gust within 0-3 ticks. A delay was added and taken out again.|no delay: `a787a07`, `scripts/check-dodge.mjs` C14, C17, C18
F8|A block that breaks the guard costs 39-50 HP over 30 ticks, the same move unblocked 56-60. So blocking it is still right.|`rulings.md` "The automatic block"; engine-proofs G6; `touchup/tools/guardbreak/q3-summary.mjs`
Base|12-05: attack rows were copied moves seen 13 times, best at step 100. More loops when serving (K 1-4) bought nothing. 88 one-sided flute pairs made him stay down 99% of the time.|no attack rows, 360 steps (`training/train/run.sh`, `rulings.md` "Recipe"); `training/AGENTS.md` rule 5
F9|With the pending answer kept and the old guard check back: guard breaks 12.1 to 4.4 a game, idle 12.3% to 7.8%; five games.|the answer part is F2's fix
F10|Running backwards for no reason, jump attacks from far, shots at an empty line, unwanted rolls.|line hold `34f7d1f`, `a21380b`; rolls `e34a8b7`, `5afd8e5`, `9c7b213`; running away: F34, F46
F11|Woody cast "teleport to an ally" with no ally there.|fixed `f41b21a` (`ALLY_ONLY` in `src/state/options.mjs`)
F12|Henry played the flute the moment he had 350 MP, also far out of its reach.|`rulings.md` "Henry's flute"; no flute in MP pairs (`3ad77ba`)
F13|23% of shots were picked with the enemy off our row, and flew past.|fixed `34f7d1f`, `a21380b`: he lines up first (`src/executor/actions.mjs`)
F14|MP pairs taught ally moves with no ally and the flute out of reach, and skipped each fighter's cheapest special.|fixed `3ad77ba`, `bddbbc1`, `f41b21a`, `0166777`
F15|In the 12-12 training later steps blocked less and picked fewer unpaid specials, but walked in more and failed more probes. No step was best at everything.|`training/train/pick_reason.py`; `rulings.md` "Recipe"
F16|Quiz questions could be answered from their wording (longest option, a price printed in the question), and on scenario groups always waiting scored 60%.|fixed `3261ca9`, `f5460f2`, `9880766`; "untested" in `training/train/train.py`; F39
F17|Nothing ruled out walking into a hazard, and jump attacks were left out of the reach and invisibility lessons.|pairs built `6a09212` (`field_punishes_walk_in`, `invisible_filter_off`, `melee_out_of_reach`)
F18|The landing "second jump" was a dash the wrong way.|fixed `e11fdb3`; F26
F19|Questions doubled in length since November: more options on the menu and more facts in the state.|measure with `scratch/ask-size.mjs`; times in F20
F21|He picked a special without the MP mostly where a move had no MP pairs (Freeze's ice blast, Firen's fire ball).|pairs added `0166777`, `51de1bd`; now F63-F65
F22|Picks 1-5 MP short are partly harmless: the MP grows back before the press. No pair sits within 25 MP of a price.|`MP_MARGIN` in `training/pair-margins.mjs`
F23|Keeping a block answer through an automatic block would save 0.3 HP a game.|`rulings.md` "Decided not to build"
F24|Of plain stars and arrows, 10% reach us within 2 ticks of showing and 53% within 5, so any delay on the reflex costs hits.|no delay: `a787a07`; `rulings.md` "No artificial reaction delay"
F25|The offline graders saw every ball as brand new while the reflex had a delay.|gone with the delay, `a787a07`; `training/scripts/check-paid-cancel.mjs` 4c
F26|A landing dash goes along the leftover drift unless the direction is held until it starts.|fixed `e11fdb3`; engine quote in the full text
F28|Firen's and Dennis's drain moves ran on while they could not hit, in 14-18% of their time.|taught, not automatic: `rulings.md` "Drain moves"; `drain_stop` pairs
F29|Two run steerings of 12-08 covered moments that hardly happen (3 of 873 run-aways, none hit).|`rulings.md` "Decided not to build"
F30|A lying fighter has no body box, so no hit box, a drain move's included, can touch him.|engine-proofs "Hitting a falling body"; the head of `training/build-flips-loop-stop.mjs`
F32|Balls of ours that were gone were still told to the model, and he blocked them.|fixed: `readArena`, `dropGone` in `training/history.mjs`, `scripts/check-fight-screen.mjs`, `check-data.py`
F33|A recorded game started late, after the enemy's first hits. Recorded and unrecorded games before 12-23 don't compare.|fixed `9845656`: 0 of 90 since
F35|He read Louis's HP limit for the transform only weakly.|pairs back `6b789dc`, spread over 155-500 HP (F65, draft)
F41|Which fighters have a special out of a hold, and that nothing taught them.|`followUpOptions` in `src/state/options.mjs`; `hold_special_mp` pairs
F42|Harness faults seen in the t9 games: hold prices missing, a false hold, late recordings, the block facing the wrong way.|fixed `f863980`, `94f643e`, `2adf2ca`, `9845656`, `ca249cc`; checked again in 90 games with `scratch/fix-check.mjs`
F43|The "same-fighter" pairs in data-t9 are Rudolf turned into the enemy he caught, which is allowed.|`rulings.md` "No mirror matches"; `check_mirror` in `check-data.py`
F44|He never picked "stop" in a drain move (0 of 821), but block ended it 34 times.|two-choice menu `3da1412`; `drain_stop` pairs
F45|The brake before a move was held back 6.5 ticks by our own double-tap guard.|fixed `4d9ad63`
F50|LouisEX's run read as an attack and his air push repeated for 100 MP; 42 of 551 answers in a drain move came after it ended.|fixed `f60ad32`, `e8a3af0`
F52|The landing pairs of data-t9 show 1 tick before landing, while live questions come 4-5 ticks before. The 90 games of 12-23 are in the data on purpose since 12-26.|repaired `6f0aabd`; `rulings.md` "The 90 games of 12-23"
F56|32 saved games have several living enemies, not 3: older games are rebuilt from their ticks.|`training/multi-enemy-games.json`, `training/build-flips-count.mjs`
F57|A drain move's first ticks had the full menu, and a special out of a block with the enemy behind went the wrong way.|fixed `f711030`, `b47883d`, `e8a3af0`
F59|The game's camera can be rebuilt from the ticks of any game.|`training/camera.mjs`
'''.strip().split('\n')
L=[l.split('|') for l in LINES];assert all(len(x)==3 for x in L)
s=open(SRC,encoding='utf8').read();P=re.split(r'(?m)^(?=## )',s);head,P=P[0],P[1:]
def key(p):
    h=p.split('\n',1)[0];m=re.match(r'## (F\d+)\.',h)
    return m[1] if m else 'Rudolf' if 'Rudolf caught' in h else 'Base' if 'Baselines' in h else h
keep=[p for p in P if key(p) in KEEP|{'Rudolf'}];arch=[p for p in P if p not in keep]
assert sorted(map(key,arch))==sorted(x[0] for x in L),set(map(key,arch))^{x[0] for x in L}
open(DST,'w',encoding='utf8',newline='\n').write('# Archived findings, in full (moved out of `training/touchup/findings.md` on 12-27)\n\nSame numbers as before. The live file keeps one line for each. "Not fixed" below was true on the date in the title; the live line says what became of it.\n\nArms: baseline = 12-05 `t5-loop-head` on harness `d163912` (25 games); step 160 = 12-12 model on 12-12 `main` (40);\nold-exec = step 160 on `main` minus the seven 12-12 executor commits (9).\n\n'+''.join(arch))
out='''# Verified findings

Each finding: the numbers, the check that reproduces them (run from `jev-harness/`), and a real example. A number that is not below as a
section is in the list at the end: one line, with where its fix or check is. Full text: `training/archive/docs/findings-archived.md`.
Models: 12-05 = `t5-loop-head`; step 160 = 12-12; t9 = 12-19, the one that plays now.

'''+''.join(keep).rstrip()+'\n\n## Archived findings, one line each\n\n| # | What it taught | Where the fix or check is |\n|---|---|---|\n'+''.join(f"| {'Runs of 12-05 and 12-12' if a=='Base' else a} | {b} | {c} |\n" for a,b,c in L)
open(SRC,'w',encoding='utf8',newline='\n').write(out);print(len(arch),'archived',len(keep),'kept',len(s.encode()),'->',len(out.encode()))
