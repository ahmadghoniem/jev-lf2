#!/usr/bin/env bash
set -euo pipefail
ROOT=/c/LF2-Remastered; N=$ROOT/neon-plan; H=$ROOT/jev-harness; OUT=$ROOT/qualia-context
BUILD=${1:-data-t4}; D=$N/$BUILD

for repo in "$H" "$N"; do
  if [ -n "$(git -C "$repo" status --porcelain)" ]; then echo "$repo has uncommitted changes: commit them first"; exit 1; fi
done
[ -d "$D" ] || { echo "no data build at $D"; exit 1; }

mkdir -p "$OUT"
[ -d "$OUT/.git" ] || git -C "$OUT" init -q -b main
git -C "$OUT" ls-files -z | (cd "$OUT" && xargs -0 -r rm -f --)

cp "$N/qualia/README.md" "$OUT/README.md"
mkdir -p "$OUT/docs/clashes" "$OUT/docs/reference"
for f in AGENTS.md LEDGER.md touchup-plan.md d9-probes.md cleanup-1204.md council-research.md \
         clashes/open-issues.md clashes/engine-proofs.md reference/comment-facts.md; do
  cp "$N/$f" "$OUT/docs/$f"
done
mkdir -p "$OUT/game"
git -C "$H" archive HEAD src | tar -x -C "$OUT/game"
cp "$H/AGENTS.md" "$OUT/game/AGENTS.md"
mkdir -p "$OUT/game/build"; cp "$H"/build/*.json "$OUT/game/build/"
mkdir -p "$OUT/train"
for f in train_r4.py vela3_encoder.py sealed_lock.py sealed_digests.txt to_bf16.py colab_touchup.sh colab_setup.sh; do cp "$N/r4/$f" "$OUT/train/$f"; done
find "$OUT" -mindepth 1 -type d -empty -not -path "$OUT/.git*" -delete

DATA_FILES=(train.jsonl val.jsonl val_prior.jsonl facts flips-train-all.jsonl flips-dev-all.jsonl head-train.jsonl
            head-val.jsonl clash-probes.jsonl multifact-probes.jsonl probes-d9-report.json flip-families.json sealed.json
            manifest.json export-summary.json head-summary.json split.json)
TGZ=$ROOT/qualia-data-$BUILD.tgz
tar -czf "$TGZ" -C "$N" "${DATA_FILES[@]/#/$BUILD/}"
if tar -tzf "$TGZ" | grep -E 'holdout'; then rm -f "$TGZ"; echo "a holdout file got into the archive: removed it"; exit 1; fi

{
  echo "# Sources"
  echo "Built $(date -u +%FT%TZ) by neon-plan/qualia/build-context.sh."
  echo "- jev-harness: $(git -C "$H" rev-parse --short HEAD) ($(git -C "$H" branch --show-current))"
  echo "- neon-plan: $(git -C "$N" rev-parse --short HEAD) ($(git -C "$N" branch --show-current))"
  echo "- data: $BUILD, packed as qualia-data-$BUILD.tgz ($(du -h "$TGZ" | cut -f1)), sha256 $(sha256sum "$TGZ" | cut -c1-16)"
} > "$OUT/SOURCES.md"

if rg -n -i -e 'qd_live_' -e 'sk-[a-z0-9]{20}' -e 'hf_[a-z0-9]{20}' -e 'AIza[0-9a-z_-]{20}' -e '@gmail\.com' "$OUT" --glob '!.git'; then
  echo "possible secret or address above: fix before committing"; exit 1
fi
git -C "$OUT" add -A
git -C "$OUT" -c core.autocrlf=false commit -q -m "Context from jev-harness $(git -C "$H" rev-parse --short HEAD), neon-plan $(git -C "$N" rev-parse --short HEAD)" \
  && echo "committed $(git -C "$OUT" rev-parse --short HEAD)" || echo "no changes"
du -sh --exclude=.git "$OUT"; ls -la "$TGZ"
