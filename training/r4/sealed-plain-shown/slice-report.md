# Slice Report

- Model out: `/content/sealed`
- Picked step: `None` (eligible: `None`, score: `None`)
- Config: variant=`calc` numbers=`shown` calc=`False` loop=`None`
- Thin thresholds: `< 40` rows (rare: matchup, tag, option), `< 100` rows (core: fighter, cat, rk).
- Note: on `rk:unlike` rows the target is the penalized bad action, so low top-1 agreement indicates avoidance.

## Split: `holdout` (n=3838)

- Overall (imitation n=2999, all n=3838): top-1 **56.5%** (95% CI [54.7%, 58.3%]), blunder **0.00%**, ECE **0.0481**, order-hold **87.5%**.
- Baselines (top-1 / blunder): random `10.1% / 9.71%`, most-common `21.6% / 0.00%`, menu-only `35.7% / 14.43%`.
- Unlike avoidance (n=839): avoidance **48.3%**, mean discouraged prob **0.4104**.
- Overall non-unlike (n=2999): top-1 **56.5%** (95% CI [54.7%, 58.3%]), blunder **0.00%**, ECE **0.0481**, order-hold **87.8%**.

### Supported slices — weakest first (64)

| Slice | n | Support | Top-1 (95% Wilson CI) | Blunder | ECE | Order Hold | Baselines (Rand / Freq / Menu) | Top-3 Confusions |
|---|---:|---|---:|---:|---:|---:|---|---|
| option:special_jump_sword | 42 | ok | 4.0% [0.7, 19.5] | 0.00% | 0.4549 | 83.3% | 6.1% / 0.0% / 32.0% | special_jump_sword->dash_attack (8); special_jump_sword->shoot (6); special_jump_sword->wait (5) |
| option:run_in | 69 | ok | 7.8% [3.1, 18.5] | 0.00% | 0.4574 | 88.4% | 6.4% / 0.0% / 0.0% | run_in->wait (24); run_in->close_distance (16); run_in->run_attack (4) |
| option:run_attack | 178 | ok | 8.9% [5.1, 15.3] | 0.00% | 0.4485 | 80.3% | 5.7% / 0.0% / 13.0% | run_attack->wait (20); run_attack->close_distance (19); run_attack->dash_attack (15) |
| option:run_out | 80 | ok | 19.7% [11.9, 30.8] | 0.00% | 0.3509 | 82.5% | 5.8% / 0.0% / 0.0% | run_out->wait (14); run_out->dash_attack (8); run_out->defend (5) |
| option:dash_attack | 100 | ok | 34.2% [24.5, 45.4] | 0.00% | 0.2127 | 80.0% | 5.9% / 0.0% / 59.2% | dash_attack->close_distance (14); dash_attack->punch (14); dash_attack->special_DA_action (7) |
| tag:enemy_open | 91 | ok | 34.9% [24.3, 47.2] | 0.00% | 0.4019 | 94.5% | 8.9% / 20.6% / 14.3% | run_attack->dash_attack (6); run_attack->grab (6); punch->close_distance (3) |
| matchup:Rudolf vs John | 82 | ok | 38.1% [27.1, 50.4] | 0.00% | 0.2038 | 86.6% | 8.3% / 9.5% / 25.4% | shoot->dash_attack (9); close_distance->shoot (4); close_distance->wait (3) |
| matchup:Louis vs Henry | 72 | ok | 42.4% [30.6, 55.1] | 0.00% | 0.2575 | 86.1% | 10.0% / 17.0% / 10.2% | special_blastpush->special_transform (5); close_distance->special_1000foot (4); close_distance->special_transform (4) |
| option:close_distance | 423 | ok | 42.9% [37.7, 48.2] | 0.00% | 0.1347 | 87.9% | 6.3% / 0.0% / 23.8% | close_distance->wait (58); close_distance->dash_attack (33); close_distance->shoot (20) |
| fighter:Louis | 241 | ok | 46.2% [39.2, 53.4] | 0.00% | 0.1643 | 84.7% | 9.3% / 16.1% / 12.4% | special_blastpush->special_transform (11); flip_up->stay_down (10); close_distance->special_1000foot (5) |
| fighter:Rudolf | 279 | ok | 46.6% [40.0, 53.4] | 0.00% | 0.1183 | 88.2% | 11.8% / 13.0% / 34.1% | run_attack->shoot (12); shoot->dash_attack (9); flip_up->stay_down (8) |
| matchup:Dennis vs Freeze | 264 | ok | 47.1% [40.5, 53.9] | 0.00% | 0.1390 | 85.6% | 10.7% / 30.0% / 30.5% | flip_up->stay_down (13); punch->close_distance (11); wait->punch (9) |
| option:special_super_punch_Ua | 62 | ok | 47.5% [32.9, 62.5] | 0.00% | 0.1230 | 87.1% | 5.2% / 0.0% / 67.5% | special_super_punch_Ua->dash_attack (6); special_super_punch_Ua->punch (5); special_super_punch_Ua->close_distance (3) |
| fighter:Dennis | 350 | ok | 49.5% [43.6, 55.3] | 0.00% | 0.1201 | 86.0% | 10.9% / 27.4% / 32.1% | flip_up->stay_down (13); punch->close_distance (11); wait->punch (9) |
| matchup:Rudolf vs Louis | 197 | ok | 50.3% [42.3, 58.4] | 0.00% | 0.1218 | 88.8% | 13.2% / 14.5% / 37.9% | run_attack->shoot (12); run_attack->dash_attack (7); defend->jump_back (6) |
| matchup:Freeze vs Deep | 141 | ok | 50.9% [41.6, 60.2] | 0.00% | 0.1095 | 90.1% | 13.6% / 18.5% / 39.8% | flip_up->stay_down (8); special_Sword->special_Down_punch (5); close_distance->special_Down_punch (4) |
| matchup:Louis vs Firen | 133 | ok | 51.8% [42.5, 61.1] | 0.00% | 0.1410 | 84.2% | 8.3% / 15.7% / 13.0% | flip_up->stay_down (6); special_blastpush->special_transform (6); punch->special_blastpush (4) |
| matchup:Woody vs Rudolf | 285 | ok | 52.9% [46.4, 59.3] | 0.00% | 0.0759 | 82.8% | 5.7% / 11.9% / 30.4% | special_cleg->special_fly_crash (10); jump_back->special_super_punch_Ua (9); roll_away->special_super_punch_Ua (7) |
| matchup:Deep vs Henry | 133 | ok | 52.9% [42.5, 63.0] | 0.00% | 0.0890 | 86.5% | 12.1% / 17.2% / 29.9% | close_distance->dash_attack (4); stay_down->flip_up (4); special_jump_sword_Da->special_blast (3) |
| fighter:Deep | 261 | ok | 53.1% [46.1, 60.1] | 0.00% | 0.0674 | 86.2% | 11.1% / 22.4% / 29.2% | close_distance->dash_attack (7); close_distance->wait (7); flip_up->stay_down (6) |
| matchup:Deep vs John | 128 | ok | 53.3% [43.8, 62.6] | 0.00% | 0.1079 | 85.9% | 10.3% / 26.7% / 28.6% | close_distance->wait (7); flip_up->stay_down (5); close_distance->dash_attack (3) |
| matchup:Davis vs Firen | 144 | ok | 53.4% [44.4, 62.3] | 0.00% | 0.1391 | 88.9% | 7.9% / 14.7% / 43.1% | run_attack->special_ball1 (6); run_attack->special_many_punch (4); special_ball1->dash_attack (4) |
| fighter:Freeze | 284 | ok | 54.0% [47.5, 60.4] | 0.00% | 0.0675 | 89.8% | 11.7% / 21.4% / 39.7% | flip_up->stay_down (12); wait->close_distance (9); close_distance->wait (6) |
| matchup:Firen vs Louis | 100 | ok | 54.6% [44.2, 64.8] | 0.00% | 0.1254 | 83.0% | 8.9% / 29.1% / 44.2% | wait->close_distance (5); wait->special_ball1 (5); run_out->special_ball1 (4) |
| rk:prior | 1597 | ok | 54.9% [52.5, 57.3] | 0.00% | 0.0737 | 87.3% | 9.8% / 25.0% / 34.9% | flip_up->stay_down (39); close_distance->wait (32); wait->close_distance (31) |
| option:roll_away | 78 | ok | 55.4% [42.4, 67.6] | 0.00% | 0.1769 | 87.2% | 5.6% / 0.0% / 3.6% | roll_away->special_super_punch_Ua (8); roll_away->dash_attack (3); roll_away->special_blastpush (3) |
| option:flip_up | 202 | ok | 55.6% [47.9, 63.0] | 0.00% | 0.0616 | 71.8% | 50.0% / 100.0% / 80.2% | flip_up->stay_down (72) |
| tag:our_guard_worn | 1235 | ok | 55.8% [52.6, 59.0] | 0.00% | 0.0273 | 83.7% | 17.9% / 24.7% / 40.4% | flip_up->stay_down (71); stay_down->flip_up (17); defend->jump_back (16) |
| matchup:Henry vs Rudolf | 68 | ok | 56.0% [42.3, 68.8] | 0.00% | 0.1396 | 94.1% | 11.5% / 26.0% / 38.0% | close_distance->shoot (6); special_super_arrow->special_blastpush (3); wait->shoot (3) |
| fighter:Davis | 330 | ok | 56.1% [50.0, 62.0] | 0.00% | 0.1092 | 90.6% | 7.7% / 14.1% / 29.0% | special_ball1->dash_attack (7); special_many_punch->dash_attack (7); run_attack->special_ball1 (6) |
| matchup:Woody vs Louis | 82 | ok | 56.3% [44.8, 67.2] | 0.00% | 0.0743 | 93.9% | 9.9% / 22.5% / 45.1% | jump_back->special_super_punch_Ua (5); punch->special_super_punch_Ua (5); flip_up->stay_down (3) |
| cat:natural | 3838 | ok | 56.5% [54.7, 58.3] | 0.00% | 0.0481 | 87.5% | 10.1% / 21.6% / 35.7% | flip_up->stay_down (72); close_distance->wait (58); wait->close_distance (49) |
| matchup:Freeze vs Firen | 70 | ok | 56.6% [43.3, 69.0] | 0.00% | 0.1333 | 88.6% | 10.5% / 24.5% / 34.0% | run_attack->close_distance (3); wait->close_distance (3); close_distance->defend (2) |
| matchup:Woody vs John | 99 | ok | 56.6% [45.9, 66.8] | 0.00% | 0.0982 | 84.9% | 10.3% / 15.7% / 30.1% | jump_back->special_super_punch_Ua (5); stay_down->flip_up (4); close_distance->dash_attack (3) |
| fighter:Woody | 580 | ok | 56.6% [52.1, 61.1] | 0.00% | 0.0700 | 84.7% | 7.8% / 14.8% / 33.8% | jump_back->special_super_punch_Ua (20); punch->special_super_punch_Ua (13); special_cleg->special_fly_crash (11) |
| matchup:Dennis vs Woody | 86 | ok | 56.7% [44.8, 67.9] | 0.00% | 0.1590 | 87.2% | 11.6% / 19.4% / 37.3% | close_distance->wait (6); special_many_foot->special_ball1 (4); wait->run_attack (4) |
| matchup:John vs Woody | 390 | ok | 57.0% [51.6, 62.3] | 0.00% | 0.0793 | 86.4% | 10.8% / 28.1% / 52.1% | wait->close_distance (13); dash_attack->punch (8); flip_up->stay_down (8) |
| matchup:Freeze vs Woody | 73 | ok | 57.1% [44.9, 68.6] | 0.00% | 0.1276 | 90.4% | 9.6% / 23.8% / 44.4% | flip_up->stay_down (4); wait->close_distance (4); close_distance->punch (2) |
| fighter:John | 584 | ok | 57.4% [52.9, 61.7] | 0.00% | 0.0568 | 86.8% | 10.6% / 25.3% / 51.3% | wait->close_distance (15); dash_attack->close_distance (14); dash_attack->punch (13) |
| matchup:John vs Dennis | 194 | ok | 58.1% [50.2, 65.5] | 0.00% | 0.0898 | 87.6% | 10.2% / 19.4% / 49.7% | dash_attack->close_distance (8); close_distance->wait (5); dash_attack->punch (5) |
| option:special_blastpush | 83 | ok | 58.1% [45.7, 69.5] | 0.00% | 0.1119 | 89.2% | 5.5% / 0.0% / 50.0% | special_blastpush->special_transform (11); special_blastpush->shoot (4); special_blastpush->special_1000foot (3) |
| matchup:Davis vs Rudolf | 186 | ok | 58.2% [50.1, 65.9] | 0.00% | 0.0946 | 91.9% | 7.4% / 13.7% / 17.8% | close_distance->special_many_punch (5); punch->special_many_punch (5); close_distance->dash_attack (4) |
| rk:pos | 1402 | ok | 58.4% [55.8, 60.9] | 0.00% | 0.0331 | 88.4% | 10.3% / 17.7% / 36.6% | flip_up->stay_down (33); close_distance->wait (26); jump_back->defend (21) |
| tag:low_mp | 2228 | ok | 59.9% [57.6, 62.2] | 0.00% | 0.0411 | 87.6% | 10.8% / 25.4% / 35.1% | flip_up->stay_down (49); close_distance->wait (45); wait->close_distance (38) |
| tag:enemy_guard_worn | 925 | ok | 60.5% [57.0, 63.9] | 0.00% | 0.0902 | 92.2% | 8.7% / 31.5% / 37.0% | close_distance->wait (24); run_in->wait (17); throw_forward->punch_held (13) |
| fighter:Firen | 401 | ok | 60.8% [55.5, 65.9] | 0.00% | 0.0656 | 85.0% | 11.0% / 28.1% / 38.6% | wait->close_distance (15); close_distance->wait (11); run_attack->wait (10) |
| option:special_DA_action | 79 | ok | 61.4% [48.4, 72.9] | 0.00% | 0.1382 | 84.8% | 5.7% / 0.0% / 47.4% | special_DA_action->wait (11); special_DA_action->close_distance (4); special_DA_action->punch (3) |
| option:special_ball1 | 244 | ok | 62.2% [55.3, 68.6] | 0.00% | 0.0490 | 86.9% | 5.6% / 0.0% / 33.8% | special_ball1->dash_attack (14); special_ball1->wait (12); special_ball1->special_fly_crash (10) |
| matchup:Firen vs Freeze | 301 | ok | 62.9% [56.7, 68.7] | 0.00% | 0.0685 | 85.7% | 11.8% / 27.8% / 36.7% | close_distance->wait (11); wait->close_distance (10); run_in->wait (9) |
| option:punch | 260 | ok | 62.9% [56.2, 69.1] | 0.00% | 0.1292 | 87.3% | 5.5% / 0.0% / 43.7% | punch->close_distance (14); punch->special_super_punch_Ua (13); punch->dash_attack (9) |
| tag:incoming | 382 | ok | 64.1% [58.6, 69.3] | 0.00% | 0.0376 | 87.7% | 13.2% / 10.6% / 20.9% | flip_up->stay_down (11); close_distance->defend (6); stay_down->flip_up (6) |
| option:wait | 542 | ok | 65.1% [60.6, 69.3] | 0.00% | 0.1117 | 93.0% | 6.7% / 100.0% / 36.9% | wait->close_distance (49); wait->special_ball1 (24); wait->dash_attack (18) |
| option:special_many_punch | 48 | ok | 66.7% [50.3, 79.8] | 0.00% | 0.3023 | 91.7% | 5.6% / 0.0% / 8.3% | special_many_punch->dash_attack (7); special_many_punch->close_distance (2); special_many_punch->defend (1) |
| option:jump_back | 282 | ok | 66.8% [60.6, 72.5] | 0.00% | 0.0650 | 88.6% | 6.8% / 0.0% / 74.0% | jump_back->defend (28); jump_back->special_super_punch_Ua (20); jump_back->punch (6) |
| option:special_cleg | 59 | ok | 70.0% [56.2, 80.9] | 0.00% | 0.1371 | 89.8% | 5.3% / 0.0% / 46.0% | special_cleg->special_fly_crash (11); special_cleg->close_distance (1); special_cleg->run_in (1) |
| fighter:Henry | 528 | ok | 70.9% [66.1, 75.2] | 0.00% | 0.0708 | 93.0% | 10.2% / 27.3% / 35.8% | close_distance->shoot (13); wait->shoot (9); flip_up->stay_down (6) |
| tag:enemy_down | 452 | ok | 72.8% [68.5, 76.8] | 0.00% | 0.0469 | 92.7% | 7.7% / 43.1% / 46.8% | close_distance->wait (15); run_in->wait (10); wait->punch (6) |
| matchup:Henry vs John | 460 | ok | 73.2% [68.1, 77.7] | 0.00% | 0.0696 | 92.8% | 10.1% / 27.5% / 35.5% | close_distance->shoot (7); flip_up->stay_down (6); wait->shoot (6) |
| matchup:Woody vs Firen | 82 | ok | 73.3% [61.0, 82.9] | 0.00% | 0.1641 | 82.9% | 10.2% / 16.7% / 43.3% | run_attack->wait (3); defend->roll_away (2); punch->special_super_punch_Ua (2) |
| option:shoot | 191 | ok | 74.8% [66.6, 81.5] | 0.00% | 0.1405 | 93.2% | 5.6% / 0.0% / 22.8% | shoot->dash_attack (11); shoot->special_blastpush (5); shoot->wait (5) |
| option:special_1000foot | 51 | ok | 76.5% [60.0, 87.6] | 0.00% | 0.1898 | 94.1% | 5.6% / 0.0% / 5.9% | special_1000foot->dash_attack (3); special_1000foot->special_transform (3); special_1000foot->punch (1) |
| option:defend | 395 | ok | 76.7% [71.5, 81.2] | 0.00% | 0.1162 | 93.4% | 5.8% / 0.0% / 19.2% | defend->jump_back (24); defend->roll_away (8); defend->dash_attack (7) |
| option:stay_down | 110 | ok | 81.7% [72.7, 88.3] | 0.00% | 0.2271 | 72.7% | 50.0% / 0.0% / 37.6% | stay_down->flip_up (17) |
| rk:unlike | 839 | ok | avoid 48.3% (p=0.410) | 0.00% | - | 86.5% | - / - / - | - |

### Thin slices — weakest first (26)

| Slice | n | Support | Top-1 (95% Wilson CI) | Blunder | ECE | Order Hold | Baselines (Rand / Freq / Menu) | Top-3 Confusions |
|---|---:|---|---:|---:|---:|---:|---|---|
| option:rush_attack | 15 | THIN (<40) | 0.0% [0.0, 24.2] | 0.00% | 0.7144 | 100.0% | 5.8% / 0.0% / 0.0% | rush_attack->punch (6); rush_attack->wait (3); rush_attack->close_distance (1) |
| option:special_Sword | 12 | THIN (<40) | 0.0% [0.0, 27.8] | 0.00% | 0.4544 | 91.7% | 5.9% / 0.0% / 0.0% | special_Sword->special_Down_punch (6); special_Sword->close_distance (1); special_Sword->dash_attack (1) |
| option:special_super_arrow | 6 | THIN (<40) | 0.0% [0.0, 56.1] | 0.00% | 0.6088 | 100.0% | 5.6% / 0.0% / 0.0% | special_super_arrow->special_blastpush (3) |
| option:special_punch_Fa | 5 | THIN (<40) | 0.0% [0.0, 43.5] | 0.00% | 0.6378 | 80.0% | 5.9% / 0.0% / 0.0% | special_punch_Fa->shoot (4); special_punch_Fa->dash_attack (1) |
| option:close_in | 4 | THIN (<40) | 0.0% [0.0, 56.1] | 0.00% | 0.6270 | 75.0% | 8.6% / 0.0% / 0.0% | close_in->wait (2); close_in->run_out (1) |
| option:special_Whirlwind | 2 | THIN (<40) | 0.0% [0.0, 79.3] | 0.00% | 0.5613 | 100.0% | 5.9% / 0.0% / 0.0% | special_Whirlwind->close_distance (1) |
| option:special_explosion | 2 | THIN (<40) | 0.0% [0.0, 79.3] | 0.00% | 0.5018 | 100.0% | 5.3% / 0.0% / 0.0% | special_explosion->punch (1) |
| option:special_heal_self | 1 | THIN (<40) | 0.0% [0.0, 79.3] | 0.00% | 0.3861 | 100.0% | 5.6% / 0.0% / 0.0% | special_heal_self->special_DA_action (1) |
| option:special_transform | 1 | THIN (<40) | 0.0% [0.0, 79.3] | 0.00% | 0.3985 | 100.0% | 5.9% / 0.0% / 100.0% | special_transform->special_blastpush (1) |
| option:throw_forward | 15 | THIN (<40) | 7.1% [1.3, 31.5] | 0.00% | 0.9281 | 100.0% | 27.4% / 0.0% / 0.0% | throw_forward->punch_held (13) |
| option:special_singlong | 10 | THIN (<40) | 22.2% [6.3, 54.7] | 0.00% | 0.3138 | 80.0% | 5.7% / 0.0% / 0.0% | special_singlong->special_many_punch (4); special_singlong->dash_attack (1); special_singlong->run_out (1) |
| option:special_many_foot | 16 | THIN (<40) | 23.1% [8.2, 50.3] | 0.00% | 0.3667 | 87.5% | 5.9% / 0.0% / 7.7% | special_many_foot->special_ball1 (4); special_many_foot->dash_attack (2); special_many_foot->punch (2) |
| option:special_jump_sword_Uj | 9 | THIN (<40) | 25.0% [4.6, 69.9] | 0.00% | 0.4214 | 88.9% | 5.9% / 0.0% / 0.0% | special_jump_sword_Uj->run_attack (1); special_jump_sword_Uj->special_blast (1); special_jump_sword_Uj->special_dash_sword (1) |
| matchup:Louis vs Deep | 36 | THIN (<40) | 26.3% [11.8, 48.8] | 0.00% | 0.2689 | 83.3% | 12.4% / 15.8% / 15.8% | defend->jump_back (2); flip_up->stay_down (2); special_blastpush->punch (2) |
| option:special_jump_sword_Da | 23 | THIN (<40) | 26.3% [11.8, 48.8] | 0.00% | 0.1769 | 78.3% | 5.7% / 0.0% / 26.3% | special_jump_sword_Da->special_blast (5); special_jump_sword_Da->close_distance (4); special_jump_sword_Da->dash_attack (2) |
| option:special_chase_ball | 14 | THIN (<40) | 27.3% [9.8, 56.6] | 0.00% | 0.3474 | 85.7% | 6.1% / 0.0% / 0.0% | special_chase_ball->dash_attack (7); special_chase_ball->special_many_foot (1) |
| option:special_biscuit | 16 | THIN (<40) | 42.9% [21.4, 67.4] | 0.00% | 0.2830 | 87.5% | 5.4% / 0.0% / 0.0% | special_biscuit->dash_attack (5); special_biscuit->special_DA_action (2); special_biscuit->defend (1) |
| matchup:Woody vs Davis | 32 | THIN (<40) | 50.0% [29.0, 71.0] | 0.00% | 0.2921 | 81.2% | 7.9% / 11.1% / 16.7% | close_distance->dash_attack (2); defend->special_super_punch_Ua (1); jump_back->defend (1) |
| option:special_jumphit | 4 | THIN (<40) | 50.0% [9.4, 90.5] | 0.00% | 0.3917 | 100.0% | 6.3% / 0.0% / 50.0% | special_jumphit->close_distance (1) |
| tag:field_standing | 32 | THIN (<40) | 58.8% [36.0, 78.4] | 0.00% | 0.2456 | 87.5% | 5.5% / 17.6% / 29.4% | close_distance->dash_attack (1); close_distance->special_super_punch_Ua (1); defend->punch (1) |
| option:special_fly_crash | 23 | THIN (<40) | 70.6% [46.9, 86.7] | 0.00% | 0.1627 | 73.9% | 5.6% / 0.0% / 23.5% | special_fly_crash->special_cleg (2); special_fly_crash->close_distance (1); special_fly_crash->special_ball1 (1) |
| option:special_Down_punch | 16 | THIN (<40) | 71.4% [45.4, 88.3] | 0.00% | 0.2871 | 75.0% | 5.4% / 0.0% / 57.1% | special_Down_punch->punch (1); special_Down_punch->roll_away (1); special_Down_punch->run_attack (1) |
| option:special_blast | 20 | THIN (<40) | 76.9% [49.7, 91.8] | 0.00% | 0.3152 | 90.0% | 5.5% / 0.0% / 38.5% | special_blast->dash_attack (2); special_blast->special_dash_sword (1) |
| option:special_dash_sword | 15 | THIN (<40) | 83.3% [55.2, 95.3] | 0.00% | 0.2464 | 93.3% | 5.7% / 0.0% / 0.0% | special_dash_sword->dash_attack (1); special_dash_sword->special_blast (1) |
| option:punch_held | 29 | THIN (<40) | 100.0% [87.5, 100.0] | 0.00% | 0.0138 | 100.0% | 29.2% / 100.0% / 100.0% | - |
| option:special__man | 2 | THIN (<40) | avoid 100.0% (p=0.002) | 0.00% | - | 100.0% | - / - / - | - |

## Split: `val` (n=3944)

- Overall (imitation n=3137, all n=3944): top-1 **58.7%** (95% CI [56.9%, 60.4%]), blunder **0.03%**, ECE **0.0199**, order-hold **86.8%**.
- Baselines (top-1 / blunder): random `10.0% / 10.09%`, most-common `22.5% / 0.00%`, menu-only `33.8% / 15.72%`.
- Unlike avoidance (n=807): avoidance **45.7%**, mean discouraged prob **0.4049**.
- Overall non-unlike (n=3137): top-1 **58.7%** (95% CI [56.9%, 60.4%]), blunder **0.03%**, ECE **0.0199**, order-hold **86.9%**.

### Supported slices — weakest first (67)

| Slice | n | Support | Top-1 (95% Wilson CI) | Blunder | ECE | Order Hold | Baselines (Rand / Freq / Menu) | Top-3 Confusions |
|---|---:|---|---:|---:|---:|---:|---|---|
| option:run_attack | 161 | ok | 16.7% [11.1, 24.3] | 0.00% | 0.3675 | 77.0% | 5.7% / 0.0% / 16.7% | run_attack->wait (22); run_attack->close_distance (20); run_attack->dash_attack (11) |
| option:run_in | 63 | ok | 26.3% [16.7, 39.0] | 1.59% | 0.3314 | 85.7% | 6.1% / 0.0% / 0.0% | run_in->wait (23); run_in->close_distance (15); run_in->shoot (2) |
| option:run_out | 101 | ok | 29.5% [21.0, 39.8] | 0.00% | 0.2791 | 85.2% | 5.8% / 0.0% / 0.0% | run_out->wait (13); run_out->defend (8); run_out->special_ball1 (7) |
| option:dash_attack | 73 | ok | 31.4% [20.3, 45.0] | 0.00% | 0.2007 | 83.6% | 5.7% / 0.0% / 70.6% | dash_attack->punch (8); dash_attack->special_ball1 (7); dash_attack->wait (6) |
| matchup:Woody vs Louis | 114 | ok | 41.3% [31.8, 51.5] | 0.00% | 0.1385 | 87.7% | 8.6% / 27.2% / 25.0% | special_super_punch_Ua->special_cleg (6); close_distance->special_cleg (4); jump_back->defend (4) |
| matchup:Firen vs Davis | 69 | ok | 43.5% [31.9, 55.9] | 0.00% | 0.1595 | 82.6% | 7.7% / 8.1% / 43.5% | special_ball1->dash_attack (7); dash_attack->special_ball1 (5); dash_attack->wait (4) |
| matchup:Davis vs Rudolf | 49 | ok | 44.1% [28.9, 60.6] | 0.00% | 0.1620 | 85.7% | 11.2% / 14.7% / 41.2% | flip_up->stay_down (4); dash_attack->close_distance (2); dash_attack->special_many_punch (2) |
| matchup:Davis vs Firen | 185 | ok | 44.8% [36.9, 52.9] | 0.00% | 0.1497 | 86.0% | 8.7% / 13.3% / 28.0% | special_ball1->special_many_punch (8); flip_up->stay_down (5); special_ball1->dash_attack (5) |
| matchup:Rudolf vs John | 158 | ok | 46.9% [38.6, 55.5] | 0.00% | 0.1331 | 87.3% | 9.8% / 16.9% / 33.1% | shoot->dash_attack (15); jump_back->dash_attack (7); close_distance->dash_attack (6) |
| matchup:Dennis vs John | 46 | ok | 47.4% [27.3, 68.3] | 0.00% | 0.2003 | 89.1% | 11.6% / 31.6% / 47.4% | close_distance->dash_attack (3); flip_up->stay_down (2); close_distance->wait (1) |
| option:close_distance | 438 | ok | 47.8% [42.6, 53.1] | 0.00% | 0.1113 | 88.4% | 6.2% / 0.0% / 22.5% | close_distance->wait (76); close_distance->dash_attack (33); close_distance->special_ball1 (22) |
| matchup:Louis vs John | 70 | ok | 47.9% [34.5, 61.7] | 0.00% | 0.1550 | 87.1% | 13.0% / 25.0% / 10.4% | special_1000foot->special_transform (4); special_blastpush->special_transform (3); close_distance->special_1000foot (2) |
| matchup:Deep vs Dennis | 124 | ok | 48.4% [38.6, 58.3] | 0.00% | 0.1454 | 89.5% | 7.4% / 16.8% / 32.6% | close_distance->dash_attack (5); close_distance->wait (5); punch->dash_attack (3) |
| option:special_super_punch_Ua | 50 | ok | 48.7% [33.9, 63.8] | 0.00% | 0.2392 | 78.0% | 5.3% / 0.0% / 64.1% | special_super_punch_Ua->special_cleg (7); special_super_punch_Ua->close_distance (3); special_super_punch_Ua->dash_attack (3) |
| fighter:Davis | 333 | ok | 49.2% [43.1, 55.3] | 0.00% | 0.0963 | 86.5% | 8.9% / 14.4% / 30.9% | flip_up->stay_down (12); special_many_punch->dash_attack (9); special_ball1->special_many_punch (8) |
| tag:field_standing | 62 | ok | 50.0% [36.1, 63.9] | 0.00% | 0.1452 | 80.7% | 11.5% / 23.9% / 23.9% | run_attack->close_distance (2); stay_down->flip_up (2); close_distance->dash_attack (1) |
| fighter:Deep | 268 | ok | 50.2% [43.5, 57.0] | 0.00% | 0.1027 | 85.8% | 10.7% / 18.2% / 36.4% | close_distance->dash_attack (6); flip_up->stay_down (6); special_blast->special_dash_sword (6) |
| matchup:Deep vs Henry | 144 | ok | 51.7% [42.7, 60.7] | 0.00% | 0.1135 | 82.6% | 13.4% / 19.3% / 39.5% | flip_up->stay_down (6); special_blast->special_dash_sword (5); run_attack->special_blast (4) |
| matchup:Freeze vs John | 87 | ok | 52.9% [41.3, 64.1] | 0.00% | 0.1243 | 82.8% | 9.8% / 21.4% / 40.0% | flip_up->stay_down (3); special_Down_punch->special_Whirlwind (3); special_ball1->close_distance (3) |
| option:special_many_punch | 59 | ok | 53.7% [38.8, 67.9] | 0.00% | 0.0878 | 88.1% | 5.7% / 0.0% / 4.9% | special_many_punch->dash_attack (9); special_many_punch->special_ball1 (5); special_many_punch->close_distance (1) |
| fighter:Rudolf | 221 | ok | 54.1% [46.6, 61.4] | 0.00% | 0.0965 | 85.5% | 10.4% / 15.7% / 39.0% | shoot->dash_attack (15); jump_back->dash_attack (9); close_distance->dash_attack (6) |
| matchup:Louis vs Deep | 61 | ok | 54.4% [40.2, 67.8] | 0.00% | 0.1583 | 86.9% | 16.6% / 30.4% / 19.6% | wait->special_1000foot (4); run_in->wait (3); stay_down->flip_up (3) |
| tag:our_guard_worn | 1230 | ok | 55.0% [51.8, 58.2] | 0.00% | 0.0409 | 82.0% | 18.7% / 25.2% / 38.0% | flip_up->stay_down (54); stay_down->flip_up (38); wait->close_distance (16) |
| fighter:Dennis | 368 | ok | 55.5% [49.7, 61.1] | 0.00% | 0.0568 | 87.0% | 11.8% / 24.3% / 23.3% | close_distance->wait (24); stay_down->flip_up (16); special_ball1->wait (10) |
| fighter:Louis | 177 | ok | 55.7% [47.2, 63.9] | 0.00% | 0.0843 | 87.0% | 12.4% / 22.9% / 14.5% | run_in->wait (4); special_1000foot->special_transform (4); special_blastpush->special_1000foot (4) |
| tag:enemy_open | 67 | ok | 55.8% [42.3, 68.4] | 1.49% | 0.1907 | 92.5% | 5.5% / 17.3% / 19.2% | run_attack->dash_attack (8); run_attack->grab (3); close_distance->punch (1) |
| matchup:Firen vs Freeze | 183 | ok | 56.0% [48.4, 63.2] | 0.00% | 0.0734 | 83.6% | 9.3% / 28.6% / 35.7% | close_distance->wait (11); wait->close_distance (11); run_attack->wait (8) |
| matchup:Dennis vs Woody | 322 | ok | 56.0% [50.1, 61.8] | 0.00% | 0.0513 | 86.7% | 11.8% / 23.8% / 21.6% | close_distance->wait (23); stay_down->flip_up (16); special_ball1->wait (10) |
| rk:prior | 1584 | ok | 57.6% [55.2, 60.1] | 0.00% | 0.0234 | 86.8% | 9.7% / 26.5% / 34.8% | close_distance->wait (46); wait->close_distance (35); flip_up->stay_down (29) |
| option:punch | 264 | ok | 58.1% [51.1, 64.7] | 0.00% | 0.1035 | 81.4% | 5.6% / 0.0% / 43.9% | punch->dash_attack (14); punch->jump_back (14); punch->wait (12) |
| matchup:Freeze vs Louis | 219 | ok | 58.6% [51.2, 65.7] | 0.00% | 0.0689 | 81.3% | 11.8% / 29.3% / 32.8% | wait->special_ball1 (10); wait->close_distance (6); flip_up->stay_down (5) |
| cat:natural | 3944 | ok | 58.7% [56.9, 60.4] | 0.03% | 0.0199 | 86.8% | 10.0% / 22.5% / 33.8% | close_distance->wait (76); wait->close_distance (59); flip_up->stay_down (54) |
| fighter:Firen | 840 | ok | 58.7% [55.0, 62.3] | 0.00% | 0.0306 | 86.7% | 9.1% / 24.6% / 36.1% | close_distance->wait (27); wait->close_distance (21); wait->special_ball1 (17) |
| fighter:Freeze | 458 | ok | 58.8% [53.7, 63.6] | 0.00% | 0.0675 | 83.4% | 11.7% / 24.2% / 35.6% | flip_up->stay_down (11); wait->special_ball1 (11); wait->punch (8) |
| matchup:Firen vs John | 170 | ok | 59.3% [50.8, 67.2] | 0.00% | 0.0787 | 82.9% | 9.1% / 16.3% / 36.3% | flip_up->stay_down (6); close_distance->wait (5); punch->dash_attack (5) |
| matchup:Davis vs John | 99 | ok | 59.5% [48.5, 69.6] | 0.00% | 0.1026 | 87.9% | 8.2% / 16.5% / 31.6% | special_many_punch->dash_attack (5); close_distance->special_ball1 (3); flip_up->stay_down (3) |
| rk:pos | 1553 | ok | 59.7% [57.2, 62.1] | 0.06% | 0.0336 | 86.9% | 10.3% / 18.4% / 32.7% | close_distance->wait (30); flip_up->stay_down (25); wait->close_distance (24) |
| matchup:Firen vs Louis | 358 | ok | 60.1% [54.5, 65.5] | 0.00% | 0.0518 | 90.2% | 9.0% / 30.4% / 32.8% | wait->special_ball1 (17); close_distance->wait (11); wait->close_distance (9) |
| option:special_ball1 | 317 | ok | 60.4% [54.3, 66.2] | 0.00% | 0.0516 | 86.8% | 5.7% / 0.0% / 34.1% | special_ball1->dash_attack (25); special_ball1->wait (24); special_ball1->close_distance (16) |
| fighter:Woody | 416 | ok | 60.5% [55.0, 65.8] | 0.00% | 0.0409 | 87.7% | 8.5% / 23.0% / 33.0% | special_super_punch_Ua->special_cleg (7); wait->special_cleg (6); close_distance->wait (5) |
| tag:low_mp | 2387 | ok | 60.7% [58.5, 62.8] | 0.04% | 0.0185 | 87.6% | 9.9% / 24.6% / 32.4% | close_distance->wait (56); wait->close_distance (48); flip_up->stay_down (28) |
| matchup:John vs Dennis | 208 | ok | 61.2% [53.7, 68.2] | 0.00% | 0.0920 | 86.1% | 9.3% / 22.9% / 45.9% | run_attack->close_distance (6); punch->roll_away (5); punch->wait (5) |
| fighter:John | 458 | ok | 61.3% [56.3, 66.1] | 0.00% | 0.0355 | 86.5% | 9.4% / 25.9% / 43.2% | wait->close_distance (14); special_DA_action->wait (10); close_distance->wait (6) |
| tag:incoming | 347 | ok | 61.4% [55.8, 66.8] | 0.00% | 0.1071 | 88.5% | 13.2% / 16.0% / 24.6% | flip_up->stay_down (13); defend->close_distance (6); stay_down->flip_up (5) |
| matchup:John vs Woody | 250 | ok | 61.5% [54.6, 67.9] | 0.00% | 0.0789 | 86.8% | 9.5% / 28.3% / 41.0% | special_DA_action->wait (9); wait->close_distance (9); wait->punch (6) |
| option:roll_away | 119 | ok | 61.8% [51.4, 71.2] | 0.00% | 0.1480 | 89.1% | 5.5% / 0.0% / 0.0% | roll_away->punch (8); roll_away->dash_attack (6); roll_away->jump_back (6) |
| matchup:Freeze vs Deep | 152 | ok | 62.1% [53.6, 69.9] | 0.00% | 0.1302 | 86.8% | 12.5% / 18.9% / 37.1% | run_attack->wait (5); flip_up->stay_down (3); punch->special_ball1 (3) |
| matchup:Woody vs Rudolf | 158 | ok | 62.8% [53.6, 71.2] | 0.00% | 0.0823 | 88.0% | 5.5% / 15.9% / 33.6% | wait->special_cleg (6); roll_away->special_super_punch_Ua (3); wait->close_distance (3) |
| option:wait | 626 | ok | 63.9% [59.7, 67.9] | 0.00% | 0.0690 | 90.9% | 6.5% / 100.0% / 29.7% | wait->close_distance (59); wait->special_ball1 (32); wait->punch (19) |
| tag:enemy_guard_worn | 776 | ok | 65.5% [61.9, 69.0] | 0.13% | 0.0460 | 90.7% | 8.1% / 33.9% / 38.0% | close_distance->wait (26); run_attack->wait (13); run_in->wait (11) |
| option:stay_down | 126 | ok | 66.1% [56.9, 74.2] | 0.00% | 0.0703 | 69.8% | 50.0% / 0.0% / 27.7% | stay_down->flip_up (38) |
| option:flip_up | 194 | ok | 66.9% [59.3, 73.6] | 0.00% | 0.0615 | 80.4% | 50.0% / 100.0% / 82.8% | flip_up->stay_down (54) |
| option:jump_back | 324 | ok | 67.3% [61.5, 72.5] | 0.00% | 0.0705 | 86.1% | 6.6% / 0.0% / 70.2% | jump_back->defend (32); jump_back->punch (19); jump_back->dash_attack (11) |
| matchup:Louis vs Henry | 46 | ok | 67.6% [51.5, 80.4] | 0.00% | 0.1525 | 87.0% | 6.5% / 10.8% / 13.5% | punch->jump_back (2); wait->defend (2); close_distance->defend (1) |
| option:special_DA_action | 81 | ok | 67.7% [55.4, 78.0] | 0.00% | 0.1106 | 91.4% | 5.8% / 0.0% / 33.9% | special_DA_action->wait (10); special_DA_action->close_distance (3); special_DA_action->dash_attack (3) |
| matchup:Woody vs John | 69 | ok | 71.9% [59.2, 81.9] | 0.00% | 0.1073 | 82.6% | 11.4% / 24.6% / 38.6% | defend->wait (2); run_in->wait (2); close_distance->special_ball1 (1) |
| matchup:Henry vs John | 249 | ok | 72.6% [66.0, 78.3] | 0.40% | 0.0907 | 90.4% | 10.6% / 23.4% / 33.5% | wait->shoot (7); special_super_arrow->special_blastpush (5); close_distance->special_blastpush (3) |
| matchup:Woody vs Dennis | 50 | ok | 73.5% [56.9, 85.4] | 0.00% | 0.1565 | 94.0% | 10.9% / 32.4% / 41.2% | special_ball1->dash_attack (2); dash_attack->special_ball1 (1); dash_attack->special_super_punch_Ua (1) |
| fighter:Henry | 405 | ok | 73.6% [68.4, 78.1] | 0.25% | 0.0775 | 91.4% | 9.4% / 22.3% / 31.3% | wait->shoot (13); close_distance->shoot (5); special_super_arrow->special_blastpush (5) |
| option:special_blastpush | 55 | ok | 73.7% [58.0, 85.0] | 0.00% | 0.1801 | 89.1% | 5.4% / 0.0% / 55.3% | special_blastpush->special_1000foot (4); special_blastpush->special_transform (3); special_blastpush->defend (1) |
| matchup:Henry vs Firen | 156 | ok | 75.2% [66.5, 82.3] | 0.00% | 0.0788 | 93.0% | 7.3% / 20.3% / 27.4% | wait->shoot (6); close_distance->shoot (4); flip_up->stay_down (2) |
| matchup:Rudolf vs Davis | 63 | ok | 76.2% [61.5, 86.5] | 0.00% | 0.2273 | 81.0% | 12.3% / 11.9% / 57.1% | defend->roll_away (2); jump_back->dash_attack (2); run_attack->dash_attack (2) |
| option:shoot | 173 | ok | 76.9% [69.0, 83.2] | 0.00% | 0.1485 | 91.3% | 5.5% / 0.0% / 18.7% | shoot->dash_attack (16); shoot->wait (7); shoot->close_distance (3) |
| tag:enemy_down | 360 | ok | 77.7% [73.1, 81.8] | 0.00% | 0.0421 | 94.4% | 7.3% / 48.6% / 54.0% | close_distance->wait (10); run_in->wait (7); wait->punch (7) |
| matchup:Firen vs Dennis | 60 | ok | 78.3% [64.4, 87.7] | 0.00% | 0.1687 | 90.0% | 10.2% / 19.6% / 47.8% | close_distance->special_ball1 (1); dash_attack->punch (1); dash_attack->special_ball1 (1) |
| option:defend | 370 | ok | 80.7% [75.7, 84.9] | 0.00% | 0.1343 | 94.3% | 5.7% / 0.0% / 27.0% | defend->roll_away (16); defend->wait (9); defend->jump_back (8) |
| rk:unlike | 807 | ok | avoid 45.7% (p=0.405) | 0.00% | - | 86.4% | - / - / - | - |

### Thin slices — weakest first (30)

| Slice | n | Support | Top-1 (95% Wilson CI) | Blunder | ECE | Order Hold | Baselines (Rand / Freq / Menu) | Top-3 Confusions |
|---|---:|---|---:|---:|---:|---:|---|---|
| option:rush_attack | 14 | THIN (<40) | 0.0% [0.0, 25.9] | 0.00% | 0.6135 | 100.0% | 5.8% / 0.0% / 0.0% | rush_attack->punch (7); rush_attack->close_distance (1); rush_attack->run_attack (1) |
| option:special_Sword | 12 | THIN (<40) | 0.0% [0.0, 27.8] | 0.00% | 0.4542 | 83.3% | 6.2% / 0.0% / 0.0% | special_Sword->special_ball1 (5); special_Sword->close_distance (2); special_Sword->special_Down_punch (2) |
| option:special_teleport_Uj | 9 | THIN (<40) | 0.0% [0.0, 65.8] | 0.00% | 0.7035 | 88.9% | 5.8% / 0.0% / 0.0% | special_teleport_Uj->close_distance (1); special_teleport_Uj->special_ball1 (1) |
| option:special_jump_sword_Uj | 8 | THIN (<40) | 0.0% [0.0, 43.5] | 0.00% | 0.5160 | 87.5% | 5.5% / 0.0% / 0.0% | special_jump_sword_Uj->special_blast (3); special_jump_sword_Uj->run_attack (1); special_jump_sword_Uj->special_dash_sword (1) |
| option:special_force_field | 5 | THIN (<40) | 0.0% [0.0, 43.5] | 0.00% | 0.5705 | 100.0% | 5.5% / 0.0% / 0.0% | special_force_field->close_distance (2); special_force_field->dash_attack (1); special_force_field->run_out (1) |
| option:special_super_arrow | 5 | THIN (<40) | 0.0% [0.0, 43.5] | 0.00% | 0.6824 | 100.0% | 5.6% / 0.0% / 0.0% | special_super_arrow->special_blastpush (5) |
| option:throw_forward | 5 | THIN (<40) | 0.0% [0.0, 56.1] | 0.00% | 0.9997 | 100.0% | 26.1% / 0.0% / 0.0% | throw_forward->punch_held (3) |
| option:close_in | 3 | THIN (<40) | 0.0% [0.0, 79.3] | 0.00% | 0.2850 | 66.7% | 5.6% / 0.0% / 0.0% | close_in->jump_back (1) |
| option:special_disappear | 3 | THIN (<40) | 0.0% [0.0, 65.8] | 0.00% | 0.4715 | 66.7% | 5.2% / 0.0% / 0.0% | special_disappear->dash_attack (1); special_disappear->shoot (1) |
| option:special_explosion | 3 | THIN (<40) | 0.0% [0.0, 65.8] | 0.00% | 0.5087 | 100.0% | 5.4% / 0.0% / 0.0% | special_explosion->defend (1); special_explosion->jump_back (1) |
| option:special_flame | 2 | THIN (<40) | 0.0% [0.0, 65.8] | 0.00% | 0.4611 | 50.0% | 5.4% / 0.0% / 0.0% | special_flame->close_distance (1); special_flame->dash_attack (1) |
| option:throw_backward | 2 | THIN (<40) | 0.0% [0.0, 79.3] | 0.00% | 0.8011 | 100.0% | 33.3% / 0.0% / 0.0% | throw_backward->punch_held (1) |
| tag:field_cast | 2 | THIN (<40) | 0.0% [0.0, 79.3] | 0.00% | 0.4668 | 100.0% | 4.8% / 0.0% / 0.0% | special_disappear->shoot (1) |
| option:special_jump_sword | 18 | THIN (<40) | 16.7% [4.7, 44.8] | 0.00% | 0.3058 | 72.2% | 6.0% / 0.0% / 25.0% | special_jump_sword->dash_attack (6); special_jump_sword->wait (3); special_jump_sword->shoot (1) |
| option:special_jumphit | 16 | THIN (<40) | 27.3% [9.8, 56.6] | 0.00% | 0.2657 | 81.2% | 7.1% / 0.0% / 54.5% | special_jumphit->wait (5); special_jumphit->dash_attack (2); special_jumphit->run_in (1) |
| option:special_chase_ball | 11 | THIN (<40) | 33.3% [12.1, 64.6] | 0.00% | 0.2390 | 81.8% | 5.8% / 0.0% / 0.0% | special_chase_ball->dash_attack (2); special_chase_ball->defend (1); special_chase_ball->punch (1) |
| option:special_blast | 29 | THIN (<40) | 36.8% [19.1, 59.0] | 0.00% | 0.1381 | 86.2% | 5.6% / 0.0% / 57.9% | special_blast->special_dash_sword (6); special_blast->dash_attack (3); special_blast->defend (1) |
| option:special_Down_punch | 21 | THIN (<40) | 38.9% [20.3, 61.4] | 0.00% | 0.1559 | 76.2% | 5.8% / 0.0% / 66.7% | special_Down_punch->special_Whirlwind (3); special_Down_punch->jump_back (2); special_Down_punch->wait (2) |
| option:special_biscuit | 10 | THIN (<40) | 40.0% [16.8, 68.7] | 0.00% | 0.2817 | 70.0% | 5.8% / 0.0% / 0.0% | special_biscuit->close_distance (3); special_biscuit->dash_attack (1); special_biscuit->roll_away (1) |
| option:special_singlong | 6 | THIN (<40) | 40.0% [11.8, 76.9] | 0.00% | 0.3400 | 50.0% | 5.3% / 0.0% / 0.0% | special_singlong->special_many_punch (2); special_singlong->dash_attack (1) |
| option:special_jump_sword_Da | 16 | THIN (<40) | 50.0% [26.8, 73.2] | 0.00% | 0.2187 | 93.8% | 5.5% / 0.0% / 50.0% | special_jump_sword_Da->close_distance (2); special_jump_sword_Da->dash_attack (2); special_jump_sword_Da->special_blast (2) |
| tag:ground_fire | 4 | THIN (<40) | 50.0% [15.0, 85.0] | 0.00% | 0.1096 | 75.0% | 5.3% / 0.0% / 25.0% | shoot->jump_back (1); shoot->run_out (1) |
| option:special_many_foot | 5 | THIN (<40) | 66.7% [20.8, 93.8] | 0.00% | 0.4383 | 80.0% | 5.4% / 0.0% / 0.0% | special_many_foot->dash_attack (1) |
| option:special_dash_sword | 25 | THIN (<40) | 68.2% [47.3, 83.6] | 0.00% | 0.2193 | 88.0% | 5.6% / 0.0% / 9.1% | special_dash_sword->special_blast (5); special_dash_sword->dash_attack (1); special_dash_sword->run_attack (1) |
| option:special_1000foot | 39 | THIN (<40) | 73.1% [53.9, 86.3] | 0.00% | 0.1326 | 87.2% | 5.8% / 0.0% / 0.0% | special_1000foot->special_transform (4); special_1000foot->close_distance (1); special_1000foot->defend (1) |
| option:special_cleg | 38 | THIN (<40) | 88.5% [71.0, 96.0] | 0.00% | 0.2769 | 92.1% | 5.5% / 0.0% / 23.1% | special_cleg->special_fly_crash (3) |
| option:special_fly_crash | 20 | THIN (<40) | 90.9% [62.3, 98.4] | 0.00% | 0.2101 | 90.0% | 5.3% / 0.0% / 36.4% | special_fly_crash->special_super_punch_Ua (1) |
| matchup:Woody vs Davis | 25 | THIN (<40) | 92.3% [66.7, 98.6] | 0.00% | 0.2679 | 88.0% | 15.4% / 23.1% / 38.5% | jump_back->special_super_punch_Ua (1) |
| option:punch_held | 14 | THIN (<40) | 100.0% [77.2, 100.0] | 0.00% | 0.0136 | 100.0% | 29.7% / 100.0% / 100.0% | - |
| option:special_Whirlwind | 11 | THIN (<40) | 100.0% [61.0, 100.0] | 0.00% | 0.5979 | 81.8% | 5.3% / 0.0% / 0.0% | - |
