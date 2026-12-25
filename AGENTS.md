# jev-harness

A System One model plays a fighter in Little Fighter 2 Remastered against the game's CPU, and every
tick is logged so games can be compared. Since 2026-12-01 games are played by the local student only (council lf2-s8
D5): the default provider `local` asks the distilled student served by the vela server in `training/serve` at
`STUDENT_URL` (default 127.0.0.1:8090), in the student's copy of each ask (`src/state/student.mjs`) with the student's
timing (loop.mjs). Every caller builds the ask one way, `buildAsk` in `src/executor/policies.mjs`: live play,
`scripts/replay-asks.mjs` and the data builders. The client is `src/student/client.mjs`; the policy is
`studentPolicy` and its run label `student` (`drex` until 2026-12-04, `jev` before 2026-10-10). Drex and the
relabeller were removed on 2026-12-04; Baseten, Fastino and the Colab elephant before that (git tag `pre-local-only`).
Never print API keys.

This is the one agent-facing instruction file for the workspace (the owner, 12-14: "i want 1 file not 2 for agent
facing instructions"): `C:/LF2-Remastered/CLAUDE.md` only imports it, so Claude Code, codex, agy and opencode read the
same text. `training/AGENTS.md` adds the training rules for work under `training/`.

## Branches: main is frozen, touch-up work goes on `touchup` (the owner, 12-14)

- `main` stays on the harness step 160 of the 12-12 run played on (`a05af05` = tag `harness-1212` plus two 12-13
  docs commits already on GitHub; the code is identical). Nothing is committed or pushed to `main` without the
  owner's go ("main should be frozen ... any touchup fixes it should be on the branch").
- Every touch-up change (code, data builders, docs) is committed on the branch `touchup`; the main checkout
  (`C:/LF2-Remastered/jev-harness`) sits on it. A worker's branch merges into `touchup`, never into `main`.
- Tags mark the two played harnesses and never move: `harness-1205` (`d163912`, the 12-05 model's 25 games) and
  `harness-1212` (`1cfaed5`, step 160's 40 games). Compare with `git log harness-1205..harness-1212` (what changed
  between the runs), `git log main..touchup` (the touch-up), `git diff main touchup -- src` (its code).
- The repo's hooks (`.git/hooks`, set as `core.hooksPath`) refuse a commit while `main` is checked out and any push
  that would move `main` on GitHub. Do not bypass them (`--no-verify`) without the owner's go.
- Every commit message ends with `Claude-Session: <session id>` and `Decided-At: <session>:<line> ("<the owner's
  words>")` for the transcript lines the change rests on (the owner, 12-14).

## Start here

Read these before re-deriving anything from transcripts (the owner, 11-26, 11-30, 12-13: one folder for active
context, no "fishing for it through the transcripts"):
1. `training/touchup/README.md`: the folder holding active context — `plan.md` (open items), `findings.md` (verified
   findings and run baselines), `rulings.md` (standing owner rulings), `infra.md` (model, Qualia recipe, Capy/Weave,
   Instabox, laptop). Old plans, reviews and fixed issues are in `training/archive/`.
2. This file: commands, game-running and reporting rules.
3. On demand only: `training/clashes/engine-proofs.md` before saying what happens in `px.js` (every quote
   `pxq.py`-verified); `training/reference/comment-facts.md` for undocumented `px.js`, OS/CDP/ffmpeg/CUDA quirks and
   empirical constants; `docs/option-rules.md` for the `judgements.jsonl` `gates` and `withheld` rule ids.

A fact worked out twice goes into `training/touchup/` (`findings.md`, `rulings.md` or `infra.md`) with its check the
same day; an entry whose check stops holding is fixed or deleted the same day. `node training/check-docs.mjs` lists
cited files and lines that no longer exist; `python -I training/engine-tools/pxq.py --doc <doc>` checks every px.js
quote in a doc.

## One question at a time, end to end (the owner, 12-05: "so batching never comes back")

The harness keeps at most one question waiting (`MAX_IN_FLIGHT = 1`, `src/executor/loop.mjs`) and puts one question in
each ask (`questionSet` in `src/executor/policies.mjs`: `action` only); the server answers one ask at a time and
compiles one row per width (`max_rows=1`, `training/serve/scripts/vela_server.py`). No batching, no second question
waiting and no flag for either without the owner's go. `node scripts/check-one-question.mjs` fails if any of this
changes.

**A question we no longer want still finishes first** (the owner, 12-06, 836eb6b2:3759: "drops the old stale pick and fire
immediately another question when it arrives so we would have a fresher snapshot than sending the question right at the
moment we considered this old shot as stale"; again 12-25, "add it as a rule"). Mark it dropped, send nothing while it is
still being answered, and build the new question from the game as it is when the old answer lands. This holds for every
reason to drop an answer: a change in the fight, a reflex, being held, a follow-up window or drain move that ended.

## Answers go in the reply; the code is the source (the owner, 12-05)

- "if i asked for information that could be grasped through a session reply do that don't draft a md file for me to
  read". A doc is for something that must outlive the session (a ruling, a recipe the code doesn't show).
- "i want the code as the concrete example not md files that may go stale": a doc points at the code that holds a
  number or a rule instead of restating it.

## Commands

- `node scripts/build-move-tables.mjs` parses the game data into `build/`. The executor reads
  `build/_profiles.json` at runtime and nothing rebuilds it, so rerun after any change to
  `src/lf2data/`. It imports the old tables to run: on an empty `build/`, write `{}` to
  `_profiles.json` and `_weapons.json` and `[]` to `_index.json`, then run it twice.
- `node scripts/launch-game.mjs` starts the game with the CDP port open. The game window must
  stay on screen (a hidden window stops the frame loop).
- `node scripts/series.mjs --fighter Henry --vs Davis --games 2 --difficulty difficult -- --label L`
  plays a batch. Anything after `--` goes to `play.mjs`. `--label` names the arm in each run's
  manifest; `scratch/john-damage.mjs <prefix>...` compares batches by label prefix (wins, HP
  dealt and taken, HP taken by source). Timing flags: `--decide-ms`
  (the least gap between asks, default 33),
  `--stale-ms` (250), `--deadline-ms` (300 for the student). Every call from any script draws
  on one request budget, kept in the temp folder (`src/student/client.mjs`).
- `--video` (play.mjs, or after `--` in series.mjs) records the game to `runs/<id>/game.mkv`
  with ffmpeg (the game picture and the student panel only, GPU HEVC encode; the window must stay
  uncovered: recording puts it on top and logs `video.coveredAtStart` / `coveredAtEnd`, 12 sample points; the round restarts once the recorder runs; batches 2-3 of
  12-20 recorded only a terminal window). The manifest's `video.picture` says where the picture sits in the frame.
  `node scripts/review-clips.mjs runs/<id> --audit` writes the move-use audit and flagged moments from the
  current tick and judgement logs without video. `--cut-only` also cuts ranked clips (two examples per kind and
  cause, `--all` for every flag), keeps critical transitions at full tick resolution and samples unchanged spans.
  Each clip has a tick map, exact log slice, digest, cropped pictures and reviewer prompt; `review-job.md` gives
  Neon the paths to assign a whole game to a Helium-high worker. `--only n` and `--max n` limit cutting, `--why`
  explains a recut (earlier clips move to `clips/earlier/<time>/`). The original recording is kept by default;
  `--delete-video` deletes it after a complete cut. No HTML page is made per run. Optional `--agy` runs
  the clip reviewers directly (agy's `agy-video` agent, `src/capture/agy-video.md`, Gemini Helium at high effort by
  default; `--model` and `--parallel` change the model and concurrency).
- `node scripts/contact-sheets.mjs runs/<id> [--fps 2] [--strips 12] [--lag 2]` writes `runs/<id>/sheets/`: whole-game
  overview sheets (16 tiles of 320 px, 2 frames per game second, tick burned in) and 7-frame strips (tick -3..+3, 640 px)
  around the audit's flagged moments, plus `index.md`. About a minute per game. The 12-20 pilot found sheets plus strips
  the fastest way for Helium to watch a game (12.5 min a game, no stream timeouts); video lags the ticks by 1-2.5 frames.
- Offline checks, no game needed: `node scripts/check-*.mjs` (notably `check-options`, `check-one-question`, `check-paired`, `check-hit-log`, `check-punch-back`, `check-menu-dispatch`, `check-move-names`).
- `node scripts/replay-asks.mjs runs/<id>... [--n 200]` rebuilds recorded asks with today's code
  from the arena logged on each judgement row (since 2026-10-22) and asks the model again: same
  pick share, picks that moved, options added or gone. Run it after an option, note or rule
  change, before games.
- Dead code: `npx knip --no-gitignore` (scratch/ is gitignored, so the flag is needed).

## How it works

Each tick (30 a second): CDP reads the game into `arena` (`src/state/`), `options.mjs` builds
grouped options, `policies.mjs` asks the model (one ask out; a newer answer supersedes an older one; an
answer older than `stale-ms` is dropped), `actions.mjs` turns the answer into keys, and
`reflex.mjs` can override it.
Runs land in `runs/<id>/`: `ticks.jsonl`, `judgements.jsonl` (one row per ask; `miss` says why a
call had no answer; `withheld` lists the options left off with the rule and reason, and `gates`
the tests behind the menu, explained in `docs/option-rules.md`), `notes.jsonl` (the user's
in-game notes), `manifest.json`. Before writing a script over `runs/`, read `scratch/INDEX.md`.

## Rules

- Same rules for every fighter: key a rule on data from the move lists and frame tables, never on
  a character's name.
- Leave decisions to the model: put the fact in the ask rather than code that picks a move,
  presses keys or hides options. Code decides only when the current frame can't start a move or
  an answer can't arrive in time; propose any new case first.
- Propose first; build only after the user agrees. When asked to observe, don't fix.
- Judge a change on several games per arm (at least two, via `series.mjs`), alternating arms, never
  on one game. Compare against earlier runs: damage dealt and taken, HP left, wins.
- After every batch, read every `runs/<id>/notes.jsonl` before reporting any result, and
  investigate, fix, or report each note. Never skip this step.
- Check a mechanic, a cause or a claim (the user's included) against the game data, code or logs
  before stating it or acting on it, and say what is still unchecked.
- Reproduce a bug with a scripted run that uses no model. "Not reproduced" or "not traced" does
  not close an investigation.
- A search that finds nothing is a first look, not an answer: before saying "none" or "never", search every saved
  game and transcript, say how many you checked, and make sure the search finds one case you already know.
  Seen: cc06fbb5:2822, 67c28c78:12 (Rudolf's caught-foe games missed twice); 4b3da385:608 ("none in 90"; 5 in 2,044).
- Before rerunning an old script on newer games, models or data, read what it assumes (log fields, defaults, model
  names, which rows it takes) against today's and check it on one case you know: a stale script fails silently.
  Seen: e8cdaaf4:1203, :1296 (clip tool built for the old logs); 4b3da385:1161 (F27); b883f297:369 (first 400 = Oct games).
- Prefer fixing the cause of a regression, the change that introduced it, over a guard on top
  of the symptom.
- Before answering "why" or "is this a limitation", look back at the transcripts and real runs
  from when it was introduced.
- No trial or feature flags. A failed experiment is removed end to end: code, docs, README.
  The asks are written one way, prompt v7, for every model (the user, 2026-11-19: "Keep v7");
  `--prompt` remains and is recorded in the manifest, and v1-v6 are in git history (`a9fca37`).
- If a fix relies on a gap in the game CPU's AI, flag it to the user before building it. Ruled out:
  standing 11 off the enemy's line (the CPU attacks only within 5 and blocks within 9), reading
  its hidden target (destX/destZ, removed 2026-09-27). Fine: mechanics that hold against any
  opponent (hit depth 16, the guard meter, fall > 40 on a falling target). The energy-ball
  blocking hint (a free CPU blocks every ball) was removed from the asks on 2026-11-05 and is not
  taught in fact school.
- Report results as counts with percentages in a table, stating each game's difficulty; compare
  only games on the same difficulty.
- Commit each change on the working branch. `scratch/` and `runs/` are gitignored; every new
  scratch script gets a row in `scratch/INDEX.md`.
- The user often replies by quoting a line of the previous message: the quoted line is the item
  being answered.

## Findings not to redo

- Star dodges (2026-09-27, 161 runs vs Rudolf; `scratch/star-flights.mjs`, `star-episodes.mjs`): stars are aimed in depth, moving the same way as the dodge step in 127 of 141
  dodges (90%). Average damage per star within 45 px: block 3.7, lane dodge 9.7, already staggered
  14.6, broken guard 20.9, knocked down 0. Over a whole barrage no first answer clearly wins; the
  HP goes in the chain while staggered. User: evading done wrong costs more than falling and
  getting up. Judge any dodge or guard change against star throwers by barrage cost
  (`star-episodes.mjs`) over several games.

## Running games

- Confirm a batch is really playing: check the game is open and the first asks are answered
  before saying games are running.
- Rotate fighters and matchups across a batch unless told otherwise.
- Prefer Qualia/Colab over the user's laptop for training and heavy evals.
- After training, the game test is paired CRAZY games, 40 pairs on the 20-fixture list (`scripts/paired-games.sh`,
  `scripts/paired-series.mjs`, `scripts/paired-report.mjs`), one student served at a time; offline checks come first.
  Loop arm only; both arms are passed to `paired-games.sh` (against whichever baseline the owner selects for the run).
- Only one harness may drive the game at a time; a second driver scrambles menus and fights.
  TaskStop on a background batch does not kill its bash loop on Windows: find the `bash.exe` loop
  and leftover `node` processes (`powershell Get-CimInstance Win32_Process`, filter on
  `series.mjs`/`menu.mjs`), `taskkill //F //T` them, and check nothing remains before the next
  batch.
- Between games `menu.mjs --setup` restarts with Esc then Enter when the fighters and difficulty
  are unchanged, and otherwise reloads the page and walks the menus. Relaunch lf2.exe only when
  both fail repeatedly ("menu setup stuck" every round): stop the batch, kill its tree,
  `node scripts/launch-game.mjs`, rerun the missing games.

## Serving a new student model (the owner, 11-27: "so it won't happen again when we download the new model")

- Start the server with `.venv/Scripts/python.exe -I scripts/vela_server.py --model <model dir> [--port N]` (from
  `training/serve`). `bf16` and `compile` are defaults since 12-05 ("i want to bake them in as the defaults");
  `--no-bf16`/`--no-compile` exist for tests only. One ask at a time and no request log are fixed, with no flag
  ("don't make it behind a flag").
- One student is served at a time (12-05): `paired-series.mjs` plays the first arm with games left, refuses to start
  while the other arm is also served, and says when to switch; `scripts/paired-games.sh` does both in turn.
- The server refuses any config with `"calc": true` (calc head removed 12-04).
- The first start compiles 20 input sizes, one row each (widths up to 2,560 tokens, `max_rows=1`; cached in
  `training/serve/compile-cache`). Wait for "listening on" before games.
- Check a new model before games:
  `.venv/Scripts/python.exe -I scripts/compile_check.py <model dir> C:/LF2-Remastered/jev-harness/training/data-t8/val.jsonl 400`
  (the val of the newest data bundle, `data-t8` since 12-12). Val, never a holdout file: the sealed holdout is read
  once per locked model (`training/archive/docs/p2-games-1202.md`, "Departures"; `training/archive/docs/housekeeping-1202.md`
  P0.3). Expect a few picks of 400 to differ and a lower median. If its head changed shape (a new input to the
  encoder), the `Compiled` wrapper in `vela_server.py` must take that input too. A looped model (`"loop"` in its
  config) compiles as is (`training/touchup/infra.md`).
- The padding to multiples of 128 tokens happens only on the compiled path. It is masked, so it does not change the
  answer, only the speed (`training/touchup/infra.md`).

## Councils

- Every council brief quotes the owner's original prompt word for word, not only the chair's paraphrase, so the seats
  can check that the chair read the intent right (11-27, `3bb7ae7e:5764`, `c20dcd73:8076`: "So it's as if I am
  delivering my initial intent and instead of how you paraphrased it."). Quote the later messages that changed the
  request too.
- Give the seats enough context to check a ruling themselves (12-11: "make sure you are passing the council enough
  context and you can nudge them to use /recall"): every brief includes the recall command and a table of the
  sessions that hold the rulings in question (template: `~/.mngr/council/lf2-final-review/context.md`). Run
  `round.mjs` with `env -u CLAUDE_CODE_SESSION_ID`, or recall hides the chair's own session from the seats.
- Seats (12-02, 12-10): sol: codex `gpt-6.2-sol`, high; gemini (Neon): agy `gemini-4-neon-high`; muse: opencode
  `meta/muse-wonder-1.0#high`. Grok (`grok-4.7`, medium) sits for final-review councils ("we can also add grok 4.7 on
  med effort"); exact model ids in `~/.mngr/council/lf2-s11/council.json`.

## Explaining results to the user

- Use plain words: the user has no ML background. Define a term or flag the first time it
  appears, or give an example with real numbers.
- Give every tick count with its time in seconds as a number: "34 ticks (about 1.1 s)",
  "14 ticks (about 0.5 s)", "7 ticks (about 0.2 s)" (30 ticks a second). Not "half a second"
  or "just over 1 s".
- Name batches by what happened in them ("Oct 4: the rush stands still while the enemy can't be
  hit"), not by run labels.
- No code names (functions, constants, option keys, file:line) in explanations; say what the
  fighter does. Keys as moves ("D→J", "walk forward + up"), never key codes.
- Before acting on or dropping a proposal because of how the user read it, check what the
  proposal or code actually does.
- Credit a move's outcome to whatever pressed its keys: a reflex can start a swing and hand the
  keys back to the model's answer.
