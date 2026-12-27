# Behaviour stage: your own analysis

## Goal
The repairs to the training pairs are decided and built. Now the behaviour stage starts: find out why our fighter plays the way he does in the moments listed below, and what, if anything, should change before the one training left. A small model ("he") picks moves in
Little Fighter 2 Remastered; our harness presses the keys. The owner, 12-28, word for word: "do all then start the behavioral analysis with the other models".

You and one other model each do this alone; Claude compares the two reports and checks them against the games.

## Read first
- `AGENTS.md`, `training/AGENTS.md`, `training/touchup/rulings.md` (the rulings bind; section "Repairs of 12-28" is what was just built), then `training/touchup/behaviour-stage.md`: the list of behaviours, what was measured, and what the owner said about each. It is the scope.
- `training/touchup/findings.md` for the F-numbers. A repair is not known to work until a training, so don't count it as solved, but don't propose it again.
- Past sessions: `env -u CLAUDE_CODE_SESSION_ID python "C:/Users/Ahmed Ibrahim/Documents/GitHub/skills/skills/recall/scripts/recall.py" grep TERM`, then `show ID --line N`. The owner's words on behaviour: daaa290f:10948, :11166, :12011 and the first message of 7a6b4e0e.

## Data
- Games of the present model: the `runs/` folders from `2026-12-19T23` on whose `judgements.jsonl` names `t9-step360-bf16` (about 200). Each has the questions, the options, the pick, the outcome and the arena every tick. The December 12 model's games (`t8-eval160`) are the comparison.
- Models: `training/train/models/t9-step360-bf16` and `t8-eval160-bf16`. `scratch/gaps-1227/sweep2.py` shows how to ask a saved question again with one fact changed.
- Pairs he was trained on: `training/data-t9/flips-train-all.jsonl`. New draft pairs are being built into `scratch/pairs-1228/draft` while you read; the older draft is `scratch/gaps-1227/draft`.

## For each behaviour in the file (sections 1 to 7, 9 and 10)
1. **How big is it?** How often it happens out of the chances he had, and what it costs: HP lost and dealt in the next 1.5 to 2 seconds against what the other picks in the same kind of moment got. A habit that costs nothing is worth saying so.
2. **What makes him do it?** One of: he was not told in time or the text is misleading (harness), the good move is not on the menu, the keys come late (harness), a pair praises it, the right move is shown nowhere, or he can't tell from what he sees. Test it: change one fact, or compare the moments where he does it with those where he doesn't.
   The owner, 12-27: find the cause, don't patch.
3. **What would you change?** Harness fix, change to existing pairs, new pairs, or nothing. For pairs: which moment, what differs between the two boards, which move goes down or up, how many, and what other lesson it could push the wrong way. The owner does not want advice in the options or one answer spoon-fed, and wants the right move left standing by itself.

Look hard at these, they are open and need a position:
- Landing: the pairs that praised the dash are out and nothing replaces them. What is a good landing move, by distance and by what the enemy does?
- After the 12-28 repairs no pair raises block against a shot. Is that a hole? `own_ball` already has a board where his ball comes at us and the block took it.
- Two fields on the same spot; flips up beside the stage edge; getting up into the same arrow; close moves from far; attacks after a throw.
- What does he do well that a change could break? List it, with the check that would show it.
- Anything you find in the games that is not in the file and costs more HP than what is.

## Rules
Change nothing in the workspace; your scripts go in your temp folder. No games, training or data build. Keep a script to about a minute and use one processor core at a time, a pair build is running. Before loading a model take `~/.mngr/gpu.lock` with `mkdir` (wait while it exists) and remove it after.
Every number with its count and the command behind it; times in ticks (30 a second) and seconds. Mark proven and guess. Name one or two example games and ticks per behaviour, so that Claude can look.

## Report
A table first: behaviour, how often, HP cost, cause (proven or guess), what to change, priority. Then a short section per behaviour. Then what must not break. End with at most eight changes for this training, best first, and what you would leave alone.
