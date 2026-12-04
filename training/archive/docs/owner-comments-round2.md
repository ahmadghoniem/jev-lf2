# Round 2: the owner read your review. Their comments, then your job.

You are resuming your own review of the LF2 training pipeline. The owner read it and left 49 comments. They agree with your verdict ("exactly"), and they are handing the rebuild to you: "neon everything is under your command."

## How to write for the owner

Plain English only. The owner does not know machine-learning terms (KL, loss term, advantage, AWR, PPO, GRPO, critic, covariate shift…). Don't use them. If an idea needs one, say what it does in everyday words; e.g. "score each move by the HP traded in the next second and a half, and train the model to favour moves that scored well" instead of "advantage-weighted regression". Short sentences, concrete numbers.

## What the owner wants (their comments, grouped; quotes are theirs)

**The mandate**
- "neon everything is under your command. You could actually video record actual games while you are playing them to get more information from the video if it's useful for you. You can include more logging … You can inspect the live game and write notes while the games are being played … you have compute units on Google Colab. Don't shy away from asking about anything that could be under your disposal to have the best way to train to do this job because I've been working on this project for two months already … We have been dogfooding a big if-else statement."
- "I'm looking to make this codebase more lean so I'd need neon's help to clean up redundancies and duplication."
- "If it would be better for you to work off of a new branch completely and do these in order then go ahead. If you want a whole new copy … and you get to copy whatever you actually want instead of pruning what you don't want, if the pruning itself is much bigger than just taking what would be actually beneficial, then we can create a whole new project just for you." Your call; justify it.
- "We shouldn't worry about combo learning in the next training run; we can look into it later."
- "Yeah those [spoon-feeding items] should never have crept in, but given the fact that I don't have the prerequisites for running this experiment, I'm lacking what should and shouldn't be done." → Write down, in plain words, the house rules for what may go in an ask and what may not, so this doesn't creep back.

**The big question: what model, trained how** (answer this directly, plainly)
- On Priority 5: "I wasn't looking to train a groundhog-1 model. I was looking to use a bigger model in reasoning that has never been trained on LF2, and from its reasoning it would teach a smaller model. That's what I had in mind, but it turns out it wasn't going as planned."
- "So are you proposing that we should train the teacher? Like a 27B open-source model, and after we train it, it would teach the student?"
- "Is your idea about teaching a teacher … and we would train another small student that would basically copy the big model, and in this case it wouldn't be reasoning, it would be a mere copy of the teacher that runs on my laptop comfortably? Or could we get a 380M, 500M or 0.6B model that can also reason? Can we get a small model running on my laptop to reason the same way as if we taught the teacher to reason, or is that not doable and we would need to copy the teacher into a small student?"
- On "1B–3B dense model quantized": "the model playing the game needs to be a System One decision model … we can try one of Liquid AI's models or Bonsai AI models … look for the latest ones that came out around November 2026." (A separate Grok job is surveying current small models; the main session will pass you its results. Use web search yourself too if you can.)
- Hardware, measured today: Intel i7-13620H, 15.6 GB RAM, RTX 4050 Laptop GPU with 6 GB. The game runs at 30 ticks a second (33 ms a tick); vela3-fast answers in about 55 ms and that is why it was chosen. A teacher used only offline (labelling, not playing) has no speed limit, and Colab GPUs are available for training.

**Facts the model must get (add these)**
- Add the enemy's facing, the enemy's guard meter and our guard meter to the state. "We should be giving a value of where the guard meter stands, rather than plain 'about to break', which doesn't say how much it would take to break the guard."
- "Each should maintain its own field instead of them overwriting each other" (the force-field cast overwrites `doing` = "blocking"/"broken_guard"; guard state, current move, etc. should be separate fields).
- Build a danger row from the moment John starts casting his force field: plain facts only — "force field", ticks until it appears (from John's frames 270–277), its distance, which side of John it appears on (needs his facing). Replace the badly written "pushes out at you and leaves a force field where it stands" (`enemykit.mjs:118`) with a plain description of the cast; details live in the danger row. The owner's wording (from Nov 15) for what a field does: "sent back at you", "cancelled", and "disarmed" for a thrown weapon. No advice added to ball options. Check: replay the logged asks where John was casting and confirm each now shows the row.
- Owner asked: "Is the enemy's missing facing a contributing reason for [the teacher firing into the force field 69% of the time]?" Answer it from the data, honestly.

**Advice and redundant text to remove or rewrite (their verdicts)**
- CPU hint "This enemy fights from range … runs away about half the time" (`policies.mjs:252-253`): remove. "We don't want to exploit CPU gaps."
- "an arrow or a special spends MP even at this range": redundant.
- `outswung` "…hit first about two times in three … get out of its reach or block first": "I explicitly stated I don't want this phrase added, yet you flagged it in the codebase." (On 2026-11-15 they rejected adding the "hit first about 2 in 3" figure.) Remove.
- Archer free-melee note ("this is the hit to use up close … saves MP for the specials"): owner doesn't see what it is for; they add that point-blank attacks (both fighters on the same spot, overlapping) don't land, plain or MP. Verify that claim against the game data (px.js / logs) and state the fact plainly if true; drop the advice.
- rush_attack lines ("Run in and hit it; the first hit also stops the drink", "Close in and hit it before it recovers", "so it recovers before you arrive"): "they try to say the same thing; I want one sentence instead of multiple spread ones." Make it one factual sentence.
- "an attack does more" (`close_distance`): redundant, missing context.
- downJump text: "one of the best sentences — thorough, complete and correct", but drop "it covers the ground quicker than walking".
- "The enemy is close enough to take the full N": redundant.
- "X HP to the enemy's Y" in the well-ahead note: the model should work out the HP gap from the two HP fields; keep only if it measurably helps. (The whole well-ahead note is advice and goes anyway.)
- `inlineDanger`: "the state [danger rows] is enough, and inlineDanger is just a copy of something that could be put in the state, so it should be removed." BUT on the clash comparison the owner also said: "this is an important thing. It was built because certain specials can be wiped out by other specials. If Firen runs at you with his fire run and you have the MP for a special that wipes out the fire run and stops him, that's better than a regular bolt that knocks him back slightly while he keeps running at you." The main session suggested keeping only the raw facts (incoming ball's class in the danger row, each of our moves' class, clash rules taught as facts) and dropping the verdict text. The owner thinks that is right but explicitly wants YOUR independent judgement first, not an echo of that suggestion: weigh it against alternatives and decide. Note the student's copy currently strips our moves' ball classes (`student.mjs:19-21`).
- Would-miss verdict ("so this would miss now"): owner thinks this is what makes the bot pick `wait` when an enemy is down. Check that against the logs; replace with plain facts (enemy lying, can be hit again in N ticks).
- "Your block goes up by itself…": owner asks "should we tell the model things outside its control that change what's best, e.g. 'your block goes up by itself' or 'you dodge the next star by yourself', like the lane dodge does?" Answer it. (If reflexes move to the model, see below, most of these disappear.)
- Henry's flute: decided. Put "lifted by Henry's flute" in the state as a fact; nothing in the option text; drop the teacher-only FLUTE_NOTE (`relabel_drex.mjs:310`). The owner wants the rule to live in Henry's flute move description, as with the other fighters' moves: `enemykit.mjs:193-196` already says "each one lifted loses 20 HP when it lands" but not that it cannot flip upright before landing; add that. Fact School already quizzes both (`factschool.py:288-293`), so the student is covered.
- `cannotEvade`: decided, keep it as a legal-move rule.
- The 2026-11-19 teacher-only notes (ground fire, heavy/unblockable defend): "yes, they should be added to our new training run" — as facts, per the house rules.

**Filters and code that decides for the model**
- Filters exist for speed, not judgement; this was agreed on Nov 19. Measured on that day's 10 student games (2,709 asks, 8.9 options on average): "can't be hit" (targetDown) hides about 12 options each time, in 20% of asks — the only filter with a real speed payoff, so it stays. Every other filter hides about 1 option. The owner: "filters stay not because they aid the model by hiding the bad ones, but because we help the model decide faster since the tokens of those answers are hidden."
- "I'd like to remove some of them." Propose which, with the speed cost of each.
- The `rush_attack` targetDown bug (`options.mjs:259`, skips regardless of `filterOn`, confirmed by the main session; same for teleport_to_enemy/lift/grab at 452-454): "so what will we do about it?" Decide and fix, consistent with the speed rule above.
- `turnedInto` (Rudolf transformed, `options.mjs:191-196`): owner asks "why??" Explain plainly (the code comment says px.js starts none of the form's D J A moves while `Mu` is set).
- `room` near the stage edge: agreed, keep.
- `cannotEvade`: "can't the model reason that it can't pick jump_back or similar moves that physically can't be done in those 4 states?" Answer: legal-move rule vs. learned.
- Mode lock while holding an enemy: owner understands it keeps only what's doable while holding (punch, throw, and the transform for the fighter who can turn into the held enemy). Confirm or correct (it is Rudolf's transform, not Henry's, per the code).
- `closeStopAt` Stops A and C: "this could be looked at again."
- Short-of-MP punch fallback: "this shouldn't be a case to begin with … it should be removed."
- Reflexes: the owner agrees with this split and wants it done: grip and blockStrike timing stay as execution; fire_step, lane_dodge, block_thrown, block_swing, grab_dizzy, the stopsBall/dodgesBall gate and the MP fallback become the model's choice, each turned into a fact the model sees ("a star is coming on your line in 9 ticks", "you are in ground fire"). Mind speed: a reflex reacts the same tick, a model call takes 2 to 8 ticks, so very fast cases may need the reflex until the model is fast enough.
- Elephant blocking against guard-breaking heavy hits 74% of the time: the owner's guess is our fighter is already in block-stun from shot A and can't do anything but block by the time shot B comes, "but there might be something we can do in this window. We don't want to lean into my thesis. I'd rather we take a look ourselves." Check it in the tick logs.

**Teacher quality and data**
- Teacher's top pick is an unaffordable special in 394 rows: "that's bad!" Teacher firing into the force field: "should be fixed." Teacher obeying commands "instead of reasoning about it, which is the whole purpose of the teacher being a much bigger model."
- Sampling: a side-chat count found 577 asks during John's cast across 83 games in `jev-harness/runs`, against about 48 in `drex-1111` (your 32 was casts with no field standing). Unverified. The owner: "we should question our sampling before running new training rounds." Audit how `drex-1111` was sampled and propose a sampling plan that deliberately pulls rare, decisive moments.

**An outside idea to assess: Laya** (https://github.com/NandhaKishorM/laya, Apache-2.0, a "System 1 decision engine": state + typed questions → probabilities in one pass). Its `Escalator` serves the small model's answer, and sends a case to a big model (e.g. a self-hosted 27B) when the small model abstains, finds the input unlike anything it knows ("unbound"), or is below a confidence line; plus a 5% random audit. The big model's answer is served and the small model learns from it, so fewer cases go to the big model over time. Its learning is a small per-question head refitted every 50 answers over a frozen 0.8B reader. Its README benchmarks itself against "Jev 1.13/1.14", probably the same decision API family our harness talks to. The owner: "we could adopt it, and I believe our model is kind of better than Laya." The main session's view: the escalation loop can't run inside a game tick (a 27B answer takes far longer than 33 ms), so it would only work offline on logged asks; and it still learns from a teacher's answer, not from what happened in the game, unless the "teacher" is replaced by outcome scoring. Give your own judgement: adopt the code, borrow the idea (confidence-based picking of which logged moments get a slow, careful label, with outcome checks), or skip. Update: the owner agrees with borrowing the idea ("that's genuinely useful"): the small model's own uncertainty picks which logged moments get extra care, plus a random spot check of the rest. Build that into your plan for the sampling and labelling steps, and say how you'd measure that it helps.

## Repo state
- `jev-harness` is a git repo, on `main`, clean. `local-model-bench` and the parent folder are not git repos.
- Run the harness with `env -u BASETEN_API_KEY node --env-file=.env …` from `jev-harness`. Never print API keys or `.env` contents.
- Overnight permissions (the owner, 2026-11-22): "I'd leave the laptop on so Neon can do its job. Neon is free to rewrite the whole thing as long as we are moving towards the new vision." You may also run and record games tonight, on these terms:
  - Only after your changes pass their offline replay checks, and only on your new branch or project. Keep `main` untouched so the current bot stays a working baseline.
  - Start the game with `node scripts/launch-game.mjs` (see `jev-harness/AGENTS.md`). The game window must stay on screen and uncovered: a hidden window stops the frame loop, and nothing else should be opened on top of it.
  - Record with `--video --keep-video` so the videos survive for analysis. Video analysis via `--agy` uses your own quota; prefer the logs, use video where the logs can't answer.
  - Purpose: fresh logs on the new asks, for the outcome-scoring step, and a fair before/after comparison (same matchups on `main` and on your branch). Elephant (Baseten) is the model to play with on new asks; the local students were trained on the old asks. At most 30 games, done by 09:00. Note on Windows: stopping a background batch can leave its bash loop running (see AGENTS.md); make sure nothing is still playing when you finish.
  - The laptop's sleep and screen-off timers on mains power are now off.
- Keep the laptop's load light tonight: no local training, no downloading or timing new models (d1-2B etc.; write down how you'd time them instead), no local student server. The game, the harness, ffmpeg recording and offline replays are fine.
- Google Colab and Drive: not tonight. Nothing should be trained before the owner has read your plan. In your report, say what you'd need from them and when.

## Your job this run

1. Decide: new branch of `jev-harness`, or a fresh project that copies only what's worth keeping. Say why in plain words.
2. Write the plan to `C:/LF2-Remastered/neon-plan/PLAN.md` (create the folder): ordered steps, each with how it is checked, and the house rules for asks. Combo learning is out of the next run.
3. Start on step 1 of your plan on the new branch (or new project) and carry on in order as far as you can verify: the ask cleanup, the added raw facts, the force-field danger row, the filter bug, removing the MP fallback. Check each with offline replays of logged asks and the repo's own tests. Then, if those checks pass, the overnight games above. Moving reflexes to the model and outcome-based training: plan them, don't run training yet.
4. Commits: only on your new branch in `jev-harness`; never on `main`; never push. For `local-model-bench` (no git), don't edit files in place: put new or changed scripts under `C:/LF2-Remastered/neon-plan/` or the new project.

## What to send back (plain English)
- Branch or project, and why.
- Answers to every owner question above (model choice and the teacher question first).
- What you changed and how each change was checked, with results; what you planned but didn't do.
- Your list of resources you want (video recording, extra logging, live notes during games, Colab, anything else) and what each would buy.
- Things you were unsure about, skipped, or found broken but didn't fix.

## Grok's survey of small fast models (arrived after this brief was written)

Read `C:/LF2-Remastered/neon-plan/grok-small-models-2026-11-22.md`. Headline: Liquid AI's open d1 decision models (d1-2B, d1-omni-600M) take a state plus named options and return a probability for each in one pass; LFM2.5-Encoder-350M is the same size class as vela3-fast. "Bonsai" is PrismML's 1-bit/ternary compression of Qwen models. None of its speed numbers were measured on an RTX 4050; some of its links and benchmark figures are unverified (one X link has no post id). Treat it as leads, and check the model cards yourself before relying on a number. If you recommend a model, include how to time it on this laptop (one forward pass at 300 / 1,000 / 1,500 tokens).
