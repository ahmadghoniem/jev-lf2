#!/usr/bin/env bash
# ARCHIVED 12-02 (housekeeping C3): part 2 one-off; it predates P0.3 (no --lock) and C2 (p2-games.sh is now paired-games.sh). Kept as a record, not to rerun.
# The overnight run (the owner, 2026-12-02, going to sleep: "pick the winnder and download it and play the game with it
# overnight and analyze the games"). The challenger is picked from the four finished students' val reports, gates first
# (lf2-s10 D7): plain-shown (eligible, 71.6) over calc-shown (eligible, 69.8); plain-learned and calc-learned fail the
# blunder gate. The loop student is still on the L4 (20 s a step, about 7 h left) and is not waited for.
# Steps: the model from Drive (only this one), the sealed holdout read once, compile_check, the game, the 80 games.
#   "C:/Program Files/Git/bin/bash.exe" C:/LF2-Remastered/neon-plan/r4/r8_night.sh
set -u
A=plain-shown; NUM=shown; M=r8-$A-bf16
R=C:/LF2-Remastered/neon-plan/r4; B=C:/LF2-Remastered/local-model-bench; H=C:/LF2-Remastered/jev-harness
D=C:/LF2-Remastered/neon-plan/data-r8-$NUM; PY=$B/.venv/Scripts/python.exe; LOG=$R/pipeline-night.log
log() { echo "$(date '+%m-%d %H:%M') $*" >> "$LOG"; }
log "night start: challenger $M"
# 1. Download (the reports are already home; rclone skips files that match).
for t in 1 2 3; do
  rclone copy gdrive:lf2-r8/models/$M "$R/models/$M" --timeout 90s -q 2>> "$LOG" \
    && rclone check gdrive:lf2-r8/models/$M "$R/models/$M" --one-way -q 2>> "$LOG" && { ok=1; break; }
  ok=""; log "download try $t failed"; sleep 60
done
[ -n "$ok" ] || { log "download failed; stopping"; exit 1; }
log "model downloaded and checked"
# 2. The sealed holdout, once, for the locked challenger.
cd "$R"
timeout 7200 "$PY" -I train_r4.py --model "$R/models/$M" --data "$D" --out "$R/sealed-$A" --eval-only --sealed end \
  --select val --extra-evals "" --facts "$D/facts" --flips-dev flips-dev-all --held-out louis_passive_armour \
  --select-skip "" --variant calc --numbers $NUM --no-strip-taught --no-names --no-select-lean --drop-list 0 \
  --drop-text 0 > "$R/sealed-$A.log" 2>&1
log "sealed eval exit $?: $(grep -o '"event": "slice_report".*' "$R/sealed-$A.log" | tail -1 | cut -c1-400)"
# 3. Compiled against plain, on 400 held-out asks.
cd "$B" && timeout 3600 "$PY" -I scripts/compile_check.py "$R/models/$M" "$D/holdout.jsonl" 400 > "$B/results/compile-check-$A.log" 2>&1
log "compile_check exit $?: $(tail -3 "$B/results/compile-check-$A.log" | tr '\n' ' ')"
# 4. The game, then the 80 games against r7Y.
cd "$H" && timeout 120 node scripts/launch-game.mjs >> "$LOG" 2>&1; log "game launch exit $?"
bash "$H/scripts/p2-games.sh" "$M" $NUM p2-final
log "games done; report: $H/runs/paired-p2-final-report.json"
