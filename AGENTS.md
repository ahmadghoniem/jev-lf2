# jev-harness

A System One model plays a fighter in Little Fighter 2 Remastered against the game's CPU, and every
tick is logged so games can be compared. Since 2026-12-01 games are played by the local student only (council lf2-s8
D5): the default provider `local` asks the distilled student served by local-model-bench's vela server at
`STUDENT_URL` (default 127.0.0.1:8090), in the student's copy of each ask (`src/state/student.mjs`) with the student's
timing (loop.mjs). Every caller builds the ask one way, `buildAsk` in `src/executor/policies.mjs`: live play,
`scripts/replay-asks.mjs`, the data builders and a relabeller. `DREX_PROVIDER=drex` (drex-max, `DREX_API_KEY` in `.env`)
stays for offline relabelling only; `play.mjs` refuses it. Baseten, Fastino and the Colab elephant were removed (git
tag `pre-local-only`). Never print API keys.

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
  (the least gap between asks, default 33), `--in-flight` (asks out at once, default 1),
  `--stale-ms` (250), `--deadline-ms` (300 for the student). Every call from any script draws
  on one request budget per provider, kept in the temp folder (`src/drex/client.mjs`); Drex's is
  about 110 a minute (its free tier refuses requests past 120).
- `--video` (play.mjs, or after `--` in series.mjs) records the game to `runs/<id>/game.mkv`
  with ffmpeg (the game picture and the Drex panel only, GPU HEVC encode; the window must stay
  uncovered). The manifest's `video.picture` says where the picture sits in the frame.
  `node scripts/review-clips.mjs runs/<id> [--agy] [--only n]` cuts clips around the
  user's notes, odd behaviour (blocking with every danger behind us, an attack started with our
  back to the foe), the end when we lost, big HP losses and runs of attacks that did no damage
  (a shot counts as a miss only after it could have arrived). Moments within 1 s of each other
  share a clip, up to 240 ticks (8 s of game, 4 minutes of video); every clip is cut unless
  `--max n`, and an earlier cut moves to `clips/earlier/<time>/` with a `why.txt` (`--why "..."`). One frame per tick, with a band drawn
  from the log, plus the log slice, a digest (HP losses with their likely cause, our moves, what
  is in the air, the asks, change rows only) and band-free crops at the ticks the digest names.
  No HTML page is made per run (the user, 2026-10-18). After a full cut it deletes `game.mkv`; pass `--keep-video` to keep it (the explainer needs it).
  `--agy` asks agy's `agy-video` agent (`src/capture/agy-video.md`, copied to
  `~/.gemini/config/agents/`) to watch each clip, with Gemini 4 Argon at low effort (`--model`
  to change). On the same 5 clips, 4 at once, Argon Low took 46-83 s a clip (95 s in all) and
  Flash Low 18-52 s (52 s), but Flash Low replied with working notes instead of a report in 2 of
  9 clips and Argon Low in 0 of 5 (2026-10-18). Stock agy (no agent, about 60 tools) on the same
  5 clips opened only the clip with view_file, gave the same causes, and read 22-37k tokens a
  clip against 15-23k, so the agent keeps view_file alone (`scratch/agy-stock/`). agy is asked
  first for anything odd in the clip, then one neutral question per moment. Flash at medium took about 2 min a clip.
  `--parallel N` asks N clips at once after all are cut (default 4). At medium, run at most 2 agy clips at once: 6 at once took
  8-10 minutes each and hit the 600 s limit. Grok is not used for clip review: it sees no
  video, only the digest and still crops (removed 2026-10-22). Crops place
  the camera from the stage width in the manifest (`loop.stageWidth`, logged since 2026-10-16).
- Offline checks, no game needed: `node scripts/check-{options,dodge,motion}.mjs`.
- `node scripts/replay-asks.mjs runs/<id>... [--n 200]` rebuilds recorded asks with today's code
  from the arena logged on each judgement row (since 2026-10-22) and asks the model again: same
  pick share, picks that moved, options added or gone. Run it after an option, note or rule
  change, before games; on elephant 73 asks take about 9 s.
- Dead code: `npx knip --no-gitignore` (scratch/ is gitignored, so the flag is needed).

## How it works

Each tick (30 a second): CDP reads the game into `arena` (`src/state/`), `options.mjs` builds
grouped options, `policies.mjs` asks the model (up to three asks out, the newest answer wins; an
answer older than `stale-ms` is dropped), `actions.mjs` turns the answer into keys, and
`reflex.mjs` can override it.
Runs land in `runs/<id>/`: `ticks.jsonl`, `judgements.jsonl` (one row per ask; `miss` says why a
call had no answer; `withheld` lists the options left off with the rule and reason, and `gates`
the tests behind the menu, explained in `docs/option-rules.md`), `notes.jsonl` (the user's
in-game notes), `manifest.json`. Each module's
header comment is its documentation. Before writing a script over `runs/`, read
`docs/analysis-scripts.md` and `scratch/INDEX.md`. Drex's limits, statuses and models are in
`docs/drex-api.md`.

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
- Prefer fixing the cause of a regression, the change that introduced it, over a guard on top
  of the symptom.
- Before answering "why" or "is this a limitation", look back at the transcripts and real runs
  from when it was introduced.
- No trial or feature flags. A failed experiment is removed end to end: code, docs, README.
  The asks are written one way, prompt v7, for every model (the user, 2026-11-19: "Keep v7");
  `--prompt` remains and is recorded in the manifest, and v1-v6 are in git history (a9fca37), with
  what each did in `src/state/prompt.mjs`.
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

- Star dodges (2026-09-27, 161 runs vs Rudolf; `scratch/star-flights.mjs`, `star-episodes.mjs`,
  `dodge-vz.mjs`): stars are aimed in depth, moving the same way as the dodge step in 127 of 141
  dodges (90%). Average damage per star within 45 px: block 3.7, lane dodge 9.7, already staggered
  14.6, broken guard 20.9, knocked down 0. Over a whole barrage no first answer clearly wins; the
  HP goes in the chain while staggered. User: evading done wrong costs more than falling and
  getting up. Judge any dodge or guard change against star throwers by barrage cost
  (`star-episodes.mjs`) over several games.

## Ledgers

- `../neon-plan/clashes/open-issues.md`: every open cause behind the user's game notes, with runs, ticks, a rerunnable
  check and fix status. Read it before analysing new notes, and update it after.
- `../neon-plan/LEDGER.md`: settled facts about the student model, the game rules we kept working out (MP, the
  Attack buffer, the fall meter, hitting a falling body, lane steering, the crouch and dash links), results by series
  label with the 12-01 corrections, the scorer's label, the user's rulings with receipts, and where work runs.
- `../neon-plan/touchup-plan.md`: the next run (two students), its order of work and its bar; `housekeeping-1202.md`
  holds each harness fix and its check. Part 2's game test is recorded in `../neon-plan/p2-games-1202.md`.
- `node ../neon-plan/check-docs.mjs` lists cited files, lines, runs and commits the docs name that no longer exist.

## Running games

- Confirm a batch is really playing: check the game is open and the first asks are answered
  before saying games are running.
- Rotate fighters and matchups across a batch unless told otherwise.
- Prefer Colab over the user's laptop for training and heavy evals.
- After training, the game test is paired CRAZY games, 40 pairs on the 20-fixture list (`scripts/paired-series.mjs`,
  `paired-report.mjs`; council lf2-s8 round 2); offline checks come first.
- Only one harness may drive the game at a time; a second driver scrambles menus and fights.
  TaskStop on a background batch does not kill its bash loop on Windows: find the `bash.exe` loop
  and leftover `node` processes (`powershell Get-CimInstance Win32_Process`, filter on
  `series.mjs`/`menu.mjs`), `taskkill //F //T` them, and check nothing remains before the next
  batch.
- Between games `menu.mjs --setup` restarts with Esc then Enter when the fighters and difficulty
  are unchanged, and otherwise reloads the page and walks the menus. Relaunch lf2.exe only when
  both fail repeatedly ("menu setup stuck" every round): stop the batch, kill its tree,
  `node scripts/launch-game.mjs`, rerun the missing games.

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

## To do

- Look into `docs/robustness-proposals.md` (2026-10-22: a dead game hanging a batch). Propose it to the user;
  remove its section once built or turned down.
