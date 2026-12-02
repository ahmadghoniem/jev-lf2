# The five part 2 students side by side

| | plain-learned | plain-shown | calc-learned | calc-shown | plain-shown-loop |
|---|---:|---:|---:|---:|---:|
| step | 1200 | 1200 | 1200 | 1200 | 1200 |
| eligible | False | True | False | True | True |
| score | 66.5% | 71.6% | 65.1% | 69.8% | 69.2% |
| val top-1 | 55.0% | 58.6% | 54.1% | 58.5% | 57.2% |
| blunder | 2.6% | 0.0% | 3.2% | 0.1% | 0.0% |
| avoid bad | 50.8% | 46.1% | 51.5% | 48.1% | 47.8% |
| flip joint | 95.3% | 99.9% | 94.7% | 100.0% | 100.0% |
| facts | 79.9% | 79.5% | 81.5% | 80.9% | 78.7% |

## Flip families (joint pass; the gate is the mean >= 85%)

| family | plain-learned | plain-shown | calc-learned | calc-shown | plain-shown-loop |
|---|---:|---:|---:|---:|---:|
| ball_overlap_miss | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% |
| burning_enemy_melee | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% |
| downed_enemy_hittable | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% |
| enemy_guard_worn | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% |
| flip_air_invulnerable | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% |
| flute_lift | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% |
| force_field_forming | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% |
| ground_fire | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% |
| ice_ball_converts_ours | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% |
| icicle_on_frozen | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% |
| incoming_piercing_vs_our_normal | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% |
| louis_armour_hp | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% |
| mp_unaffordable_special | 10.0% | 100.0% | 0.0% | 100.0% | 100.0% |
| our_guard_near_break | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% |
| punch_back_vs_strong_ball | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% |
| reflect_special_vs_strong_ball | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% |
| standing_field_between | 100.0% | 97.5% | 100.0% | 100.0% | 100.0% |
| thrown_fall | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% |
| unblockable_incoming | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% |

## Fact School, the 12 weakest kinds (by the first student's order)

| kind | plain-learned | plain-shown | calc-learned | calc-shown | plain-shown-loop |
|---|---:|---:|---:|---:|---:|
| lift_landing_damage | 0.0% | 100.0% | 100.0% | 100.0% | 100.0% |
| basic_guard | 25.0% | 25.0% | 25.0% | 25.0% | 35.0% |
| knocks_down | 30.3% | 30.3% | 36.4% | 45.5% | 30.3% |
| rule_basic_attacks | 33.3% | 33.3% | 33.3% | 33.3% | 33.3% |
| recall | 37.5% | 42.5% | 47.5% | 55.0% | 55.0% |
| volley | 41.7% | 50.0% | 41.7% | 58.3% | 41.7% |
| damage_bands | 50.0% | 0.0% | 100.0% | 50.0% | 50.0% |
| in_air_followup | 50.0% | 50.0% | 50.0% | 50.0% | 0.0% |
| mp_cost | 53.6% | 56.0% | 64.3% | 58.3% | 56.0% |
| recall_from_mp | 60.6% | 57.6% | 57.6% | 57.6% | 48.5% |
| reach_range | 66.7% | 59.7% | 70.8% | 63.9% | 58.3% |
| guard_cost | 68.2% | 77.3% | 77.3% | 77.3% | 80.3% |

## Probes (round 6; val games and synthetic arenas on them)

| probe (n) | plain-learned | plain-shown | calc-learned | calc-shown | plain-shown-loop |
|---|---:|---:|---:|---:|---:|
| fire_run (25) | 24.0% | 60.0% | 40.0% | 80.0% | 56.0% |
| flip:block_pose_plain_attack (40) | 42.5% | 32.5% | 45.0% | 35.0% | 40.0% |
| flip:fire_run_normal_ball (27) | 18.5% | 11.1% | 44.4% | 7.4% | 33.3% |
| flip:our_guard_broken (60) | 3.3% | 40.0% | 13.3% | 46.7% | 23.3% |
| probe_dizzy (570) | 75.3% | 90.5% | 77.9% | 85.6% | 91.2% |
| probe_dizzy_d9_trained_label (76) | 80.3% | 100.0% | 82.9% | 90.8% | 98.7% |
| probe_hold (65) | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% |
