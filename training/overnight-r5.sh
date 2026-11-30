#!/usr/bin/env bash
# Round 5 overnight (2026-11-25, the owner: "run this while i'm not here ... till the new model is downloaded ... play 20
# games ... and record them"). Stages, each logged to overnight-r5.log; a failed stage stops the run:
#   1 build   data-r5 on an instabox (rebuild-r5.sh), pulled back, box deleted
#   2 filter  r4/filter_r4b.py on the PC, rebuild-info.json
#   3 check   counts per family and split leakage (stops on a leak)
#   4 train   r4/r5_pipeline.sh: Colab, best checkpoint, 16-bit download to r4/models/r5E-bf16
#   5 games   jev-harness/scratch/r5-games.sh: 20 recorded games with r5E
#   bash overnight-r5.sh [first stage, default 1]
set -u
N=C:/LF2-Remastered/neon-plan; D=$N/data-r5; T="C:/Users/Ahmed Ibrahim/tmp-rebuild"; BOX=lf2-r5; FROM=${1:-1}
LOG=$N/overnight-r5.log
log() { echo "$(date '+%m-%d %H:%M') $*" >> "$LOG"; }
die() { log "STOPPED: $*"; exit 1; }
export MSYS_NO_PATHCONV=1 INSTABOX_NO_UPDATE_CHECK=1
export INSTABOX_API_KEY=$(grep -o 'ibk_[a-z0-9]*' "C:/Users/Ahmed Ibrahim/Desktop/instabox.md" | head -1)
ib() { for i in 1 2 3; do instabox "$@" && return 0; sleep 20; done; return 1; }  # TLS timeouts on 11-24
COMMIT=$(git -C C:/LF2-Remastered/jev-harness rev-parse --short HEAD)
log "start at stage $FROM, harness $COMMIT"

if [ "$FROM" -le 1 ]; then
  instabox rm $BOX --yes >/dev/null 2>&1 || true  # a box left by an earlier try
  ib create --name $BOX --delete-after 8h >> "$LOG" 2>&1 || die "instabox create"
  ib push $BOX "$T/lf2.tgz" /data/lf2.tgz >> "$LOG" 2>&1 || die "push"
  ib exec $BOX --timeout 600 -- "set -e; mkdir -p /data/lf2 && cd /data/lf2 && tar -xzf /data/lf2.tgz && rm /data/lf2.tgz
    cd neon-plan && sed -i 's#file:///C:/LF2-Remastered#file:///data/lf2#g; s#C:/LF2-Remastered#/data/lf2#g' *.mjs
    swapon --show | grep -q . || { sudo fallocate -l 4G /data/swapfile && sudo chmod 600 /data/swapfile && sudo mkswap /data/swapfile && sudo swapon /data/swapfile; } || true
    node -v; free -g | head -2" >> "$LOG" 2>&1 || die "unpack"
  ib exec --background $BOX -- "bash /data/lf2/neon-plan/rebuild-r5.sh /data/lf2 $COMMIT; touch /data/lf2/DONE" >> "$LOG" 2>&1 || die "start build"
  log "build started"
  for i in $(seq 1 120); do
    sleep 60
    instabox exec $BOX --timeout 60 -- 'test -f /data/lf2/DONE' >/dev/null 2>&1 && break
  done
  ib exec $BOX --timeout 120 -- 'grep -E "^===|FAILED" /data/lf2/neon-plan/data-r5/rebuild-r5.log; tail -c 1500 /data/lf2/neon-plan/data-r5/rebuild-r5.log' >> "$LOG" 2>&1
  instabox exec $BOX --timeout 60 -- 'grep -q "REBUILD DONE" /data/lf2/neon-plan/data-r5/rebuild-r5.log' >/dev/null 2>&1 || die "build failed (box $BOX kept for a look)"
  ib exec $BOX --timeout 300 -- 'cd /data/lf2/neon-plan/data-r5 && tar -czf /data/out.tgz --exclude=scored.jsonl .' >> "$LOG" 2>&1 || die "pack"
  mkdir -p "$T/out-r5" && ib pull $BOX /data/out.tgz "$T/" >> "$LOG" 2>&1 || die "pull"
  mkdir -p "$D" && tar --force-local -xzf "$T/out.tgz" -C "$D" || die "untar"
  cp $N/data-r4/scored.jsonl $D/scored.jsonl
  ib rm $BOX --yes >> "$LOG" 2>&1 || log "box $BOX not removed (it deletes itself after 8 h)"
  log "build pulled: $(wc -l < $D/train.jsonl) train rows, $(wc -l < $D/flips-train-all.jsonl) train pairs"
fi

if [ "$FROM" -le 2 ]; then
  PY=C:/LF2-Remastered/local-model-bench/.venv/Scripts/python.exe
  $PY -I $N/r4/filter_r4b.py "$D" >> "$LOG" 2>&1 || die "filter"
  $PY -I - "$D" "$COMMIT" >> "$LOG" 2>&1 <<'EOF' || die "rebuild-info"
import json, sys, pathlib
d = pathlib.Path(sys.argv[1]); b = json.loads((d / "build-info.json").read_text())
b["harness_commit"] = sys.argv[2]; b["filters"] = json.loads((d / "council-final-filter.json").read_text())
b["script"] = "rebuild-r5.sh + r4/filter_r4b.py data-r5"
(d / "rebuild-info.json").write_text(json.dumps(b)); print("rebuild-info written")
EOF
fi

if [ "$FROM" -le 3 ]; then
  PY=C:/LF2-Remastered/local-model-bench/.venv/Scripts/python.exe
  $PY -I - "$D" >> "$LOG" 2>&1 <<'EOF' || die "check failed"
import json, sys, collections, pathlib
d = pathlib.Path(sys.argv[1]); rd = lambda f: [json.loads(l) for l in open(d / f, encoding="utf8") if l.strip()]
split = json.loads((d / "split.json").read_text()); val = set(split["val"])
train, vrows = rd("train.jsonl"), rd("val.jsonl")
ft, fd = rd("flips-train-all.jsonl"), rd("flips-dev-all.jsonl")
leaks = {"train rows from val games": sum(r["run"] in val for r in train),
         "train pairs from val games": sum(r["run"] in val for r in ft),
         "dev pairs from train-only games": sum(r["run"] not in val for r in fd)}
fam = lambda rows: dict(sorted(collections.Counter(r["family"] for r in rows).items()))
days = collections.Counter(r["outcome"]["day"] for r in train)
diag = sum(1 for r in train if r["rk"] == "pos" and "dash_attack" in r["questions"]["action"]["target"]
           and "diagonal" in str(r["questions"]["action"]["options"].get("dash_attack", "")).lower())
rule = sum(1 for r in train if r.get("cat") == "rule")
print(json.dumps({"train": len(train), "val": len(vrows), "train_days_from_1118": {k: v for k, v in sorted(days.items()) if k >= "2026-11-18"},
                  "diagonal_dash_pos_rows": diag, "transform_rule_rows": rule, "flips_train": fam(ft), "flips_dev": fam(fd),
                  "leaks": leaks}, indent=1))
sys.exit(1 if leaks["train rows from val games"] or leaks["train pairs from val games"] else 0)
EOF
  log "check passed"
fi

if [ "$FROM" -le 4 ]; then
  log "training (r4/r5_pipeline.sh, its own log r4/pipeline-r5.log)"
  bash $N/r4/r5_pipeline.sh
  [ -f $N/r4/models/r5E-bf16/.done ] || die "no r5E model downloaded (see r4/pipeline-r5.log)"
  log "model downloaded: r4/models/r5E-bf16"
fi

if [ "$FROM" -le 5 ]; then
  log "games: 20 recorded (jev-harness/scratch/r5-games.sh)"
  bash C:/LF2-Remastered/jev-harness/scratch/r5-games.sh $N/r4/models/r5E-bf16 r5E-1125 >> "$LOG" 2>&1 || die "games"
  log "games done"
fi
log "ALL DONE"
