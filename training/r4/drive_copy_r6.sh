#!/usr/bin/env bash
# Runs on the Colab VM (2026-11-25, the owner closes the laptop): as each round-6 model finishes (R6C_DONE, R6S_DONE),
# copy its 16-bit folder and logs to Google Drive (MyDrive/lf2-r6/), once Drive is mounted at /content/drive.
#   nohup bash /content/drive_copy_r6.sh > /content/drive_copy.out 2>&1 &
D=/content/drive/MyDrive/lf2-r6
for i in $(seq 1 1440); do  # up to 12 h
  if [ -d /content/drive/MyDrive ]; then
    mkdir -p $D
    for v in C S; do
      if [ -f /content/R6${v}_DONE ] && [ ! -f $D/r6$v-bf16/.copied ]; then
        mkdir -p $D/r6$v-bf16 && cp -r /content/r6$v-bf16/. $D/r6$v-bf16/ && cp /content/r6$v/log.jsonl $D/r6$v-bf16/log.jsonl \
          && cp /content/r6$v.log $D/r6$v-bf16/train.log && touch $D/r6$v-bf16/.copied && echo "$(date -u +%H:%M) r6$v copied"
      fi
    done
    cp /content/r6.out $D/r6.out 2>/dev/null
    [ -f $D/r6C-bf16/.copied ] && [ -f $D/r6S-bf16/.copied ] && { echo "$(date -u +%H:%M) all copied"; exit 0; }
    pgrep -f colab_r6.sh >/dev/null || [ -f /content/R6S_DONE ] || { echo "$(date -u +%H:%M) training stopped early"; tail -c 2000 /content/r6?.log > $D/failed.txt; exit 1; }
  fi
  sleep 30
done
