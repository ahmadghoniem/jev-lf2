# Goal
Review one clip of a Little Fighter 2 game that a program (the harness) played as {{us}} against {{foe}} on {{difficulty}} difficulty, and explain why things happened. Question: {{question}}
Do not change any file.

# Repo context
- The game runs at 30 ticks a second. Each tick the harness reads the game, offers a model a menu of options, and presses keys for the answer. A reflex layer can override the answer.
- The digest at the end of this brief is worked out from the log for the clip's ticks. Read it first; it holds every number you need.
  - "Order": the answer in force on that tick. A new answer takes effect a few ticks after its ask.
  - dx dz: the foe's position minus ours. dx > 0: the foe is to our right. dz is depth; > 0: the foe is lower on screen. A hit needs |dz| within about 16. "back turned" after a fighter's state: it faces away from the other fighter (a block works only facing the attack).
  - "Usable ticks": ticks where our fighter was neutral, walking or running and so could act. Ticks in a move, reeling, falling or knocked down cannot be used.
  - "Likely from": the digest's guess at the cause of each HP loss (the nearest foe's move, or a projectile within 120 px). Check it.
  - Under each model ask: the options offered, the options withheld with `[rule: reason]`, and the gates (the tests behind the menu). The rule ids and gates are explained in {{glossary}}. A hit that a withheld or offered option let through is a cause in the harness's own rules; name the rule id.
- Pictures: game frames with no text band, cropped around the fighters, at the ticks the digest names (listed under Files). Open each with read_file. The panel at the lower left is the harness's overlay and can lag 3 ticks. Do not read numbers from pictures; take numbers from the digest. Use the pictures for what the log lacks: poses, contact, facing, projectiles, weapons.
- Tell the fighters apart by position (dx), never by how they look. Name moves by the digest's move names.
- Code: the repo is {{repo}}. Do not open source files. When the glossary's line for a rule is too thin to judge, say so under Unsettled.

# Acceptance criteria
The report has exactly these four sections, in this order:

## Answer
At most 80 words. Lead with the cause: what our fighter did or failed to do that let the hit through, then the hit. Name the rule id when a harness rule was part of it.

## Causes
One block per HP loss of our fighter (merge the hits of one combo):
`tick N (S s): <foe move> hits, HP a -> b. Started at tick M. Usable ticks: <list or none>. Keys on them: <toward/away>. Order in force: <order>. Rule: <rule id or none>. Cause: <one sentence>.`
Then one line per move of ours that missed, with the reason (too far in x, off the line in depth, the foe blocking or moving away, the foe not hittable, our move interrupted).

## Picture vs digest
Each disagreement with its tick and the picture it came from, or "none found".

## Unsettled
What the digest and the pictures do not settle, or "nothing".

Rules: give every tick with its seconds (tick / 30, one decimal). Mark each claim [log], [seen] or [both]. If you cannot tell from a picture, write "can't tell". Do not give advice on how to play. Do not fill gaps with what usually happens in fighting games.

# Files
- Digest: {{digestPath}} (the same text is at the end of this brief)
- Per-tick table, only if the digest's change rows leave a gap: {{logPath}}
- Rule glossary: {{glossary}}
- Pictures:
{{crops}}

# How to verify
Every tick in the Causes section appears in the digest. Every [seen] claim names the picture it came from.

# Guardrails
Read only. Do not write, move or delete files, run scripts or commit. Do not open the video, the sheets or the jsonl logs.

# Digest
```
{{digest}}
```
