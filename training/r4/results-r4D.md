# Round 4b (variant D) results, 2026-11-24
Model `models/r4D-bf16` (best = step 525 of 692, L4, harness 51d070b, data after council-final filters).
Dev flips (`flips-dev-all-*.json`): trained families, state_only pass D 319/334 vs A 28, FxC 9, random/most-common 0,
menu-only D 0; text_also D 305/311 vs menu-only D 130, FxC 50, A 64. Held out: flute 1/60, block_from_behind 0/40,
flip_air 3/40, louis_armour 0/60, mp_unaffordable 34/40.
Test, 360 pairs (scored once; `cf-D.jsonl`, `cf-FxC-51d070b.jsonl`, `cf-A-51d070b.jsonl`), by margin / blunders:
D 236/320 (74%), 40 blunders; FxC 116/320 (36%), 111; A 84/320 (26%), 131. Right way: D 88%, FxC 76%, A 69%.
D weak spots: flute_lift 3/40 by margin, top pick ruled out 40/40; louis_armour_hp 0/40 by margin (FxC 36/40).
