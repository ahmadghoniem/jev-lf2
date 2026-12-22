# Touch-up: why the 12-12 model plays worse than the 12-05 one

The working folder for finding what went wrong between the 12-05 run and the 12-12 run, and for the touch-up that
gets the model back on its feet. Read this folder first; other docs only where a row here points at them.

## The owner's words (session b5304089, 12-13)

> how about you reflect on all the decisions we've made to the harness, the training data, and all in between since
> the last training and this one ... we need to find out what is the root cause behind this major regression ... im
> open to alot of changes don't assume anything that went in between as something i'm biased towards

> No attack rows. I don't think that is the reason why we are having a problem. We could add some attack rows, but
> not a lot because adding a lot would make the model biased. 28% of the pairs about blocking, so I need to figure out
> why is that.

> the main problem that I think will happen, we are getting this much, much worse performance is because the model
> could not do the moving part that the executor did and excelled on on its own. The model gets to only pick one
> thing every X ticks ... I don't want you to be biased by this last sentence.

> we could keep what the executor was doing good, and the quick wins that we could remove from the executor's
> responsibilities and put into the model without disturbing how it would behave ... instead of our ambitious
> approach of removing most of the executor stuff.

> I want to figure out if the kind of stuff that we were working on actually did get into the model, like picking X
> over Y because X is better than Y when it comes to special moves.

> I'm not looking to jump into conclusions or make any kind of grand edits. I want to review. I want to figure out
> what went wrong and think alongside you and Neon. I want to be in control of this.

> i don't want probably i want you to check and come back (this is for everything moving forward)

## Ground rules for this folder
- Every claim carries a check: a command, a run and tick, or a commit. "Probably" is not a finding.
- Explanations come with a real example from a game.
- Nothing is built, reverted or retrained without the owner's go.

## Files
- `plan.md`: investigation hypotheses (H1–H8), open research items, worker tracks, and decision list.
- `behaviours.md`: odd behaviours of the t9 model, each with count, history and cause; awaiting the owner's review.
- `findings.md`: verified findings (F1–F36) plus earlier run baselines, each with its check.
- `rulings.md`: standing owner rulings (executor, reflex, asks, data/pairs, training/downloads) with quotes and receipts.
- `infra.md`: model architecture, Qualia launch recipe, Capy/Weave limits, Instabox/locks, and laptop disk state.
- On-demand reference outside this folder: `training/clashes/engine-proofs.md` (`px.js` game rules), `training/reference/comment-facts.md` (runtime/CDP/CUDA quirks & constants), `AGENTS.md` (harness commands & rules).
- The canvas (in the sibling Hypermark repo): `bun run dev:annotate`, then open /lf2-regression.html (source src/annotate/lf2-regression.html).

## The two runs
| | 12-05 baseline | 12-12 |
|---|---|---|
| Model | `train/models/t5-loop-head-bf16`, step 100 of 600, looped (layers 9-17, K=2) | `train/models/t8-eval160-bf16` (step 160) and `t8-eval40-bf16` (step 40) of 360, looped the same way |
| Data | `data-t5`: 1,513 attack rows, Fact School, 88,570 head rows (the head is not served) | `data-t8`: Fact School and can't-work pairs, no attack rows |
| Harness in its games | `d163912` (tag `harness-1205`) | `main` of 12-12 (`1cfaed5`, tag `harness-1212`; games also ran on `6c5ab61` and `3edd0f5`, tooling commits only); A/B: `oldexec` branch |
| Games | 25 (`runs/paired-t5-loop.jsonl`) | step 160: 40, step 40: 6 (`runs/paired-t8-160v40.jsonl`); old-executor A/B: 9 (`../wt-oldexec/runs/`) |

Run lists: `runs/{loop-head,challenger,control,oldexec,fairtest}.txt`; the scripts behind `findings.md` are in `tools/`.

Branches (the owner, 12-14: "main should be frozen ... any touchup fixes it should be on the branch"): `main` stays on
the 12-12 harness; every touch-up commit goes on `touchup` (rules and hooks: `../../AGENTS.md`, "Branches"). The two
played harnesses are tags that never move. `git log harness-1205..harness-1212` lists the 368 commits between the two
runs' games (`changes.json` groups them into decisions); `git log main..touchup` lists the touch-up; `git diff main
touchup -- src` shows its code.
