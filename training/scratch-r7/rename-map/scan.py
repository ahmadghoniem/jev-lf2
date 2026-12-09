"""Map every place a special move's name appears (investigation only; renames nothing).

Reproduces the rename map:
    python training/scratch-r7/rename-map/scan.py

Reads the repo as-is and writes map.json next to this file.
Covers: name origin, per-fighter current names, proposed test aliases,
every downstream reader/rewrite/hard-code, counts per file, data-bundle
impact, replay paths, clashes, and what must be regenerated.
"""
import json
import re
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path("C:/LF2-Remastered")
HARNESS = ROOT / "jev-harness"
NEON = ROOT / "jev-harness" / "training"
OUT = Path(__file__).parent / "map.json"

# ---------------------------------------------------------------- test proposal
# (fighter, old move name) -> new move name. Bare frame names as in _profiles.json
# move.name (not the special_ option key). Scope: 10 playable + LouisEX.
PROPOSAL = {
    ("Firen", "ball1"): "fire_ball",
    ("Freeze", "ball1"): "ice_blast",
    ("Davis", "ball1"): "energy_blast",
    ("Dennis", "ball1"): "energy_blast",
    ("Woody", "ball1"): "energy_blast",
    ("John", "DA_action"): "energy_blast",
    ("Deep", "blast"): "energy_blast",
    ("Davis", "singlong"): "dragon_punch",
    ("Davis", "jumphit"): "leap_attack",
    ("Deep", "jump_sword_Da"): "strike",
    ("Deep", "jump_sword_Uj"): "leap_attack",
    ("Dennis", "c_foot"): "whirlwind_kick",
    ("Dennis", "chase_ball"): "chasing_blast",
    ("Firen", "burn_run"): "fire_run",
    ("Freeze", "Down_punch"): "icicle",
    ("Freeze", "Sword"): "summon_sword",
    ("Freeze", "Whirlwind"): "whirlwind",
    ("Henry", "5_arrow"): "multiple_shot",
    ("Louis", "blastpush"): "phoenix_palm",  # Louis only; Henry keeps blastpush
    ("Louis", "1000foot"): "shadowless_kick",
    ("Louis", "r-catch"): "whirlwind_throw",
    ("Rudolf", "punch_Fa"): "ninja_stars",
    ("Rudolf", "jump_sword"): "leap_attack",
    ("Rudolf", "disappear"): "invisibility",
    ("Rudolf", "+man"): "double",
    ("Woody", "super_punch_Ua"): "flip_kick",
    ("Woody", "cleg"): "turning_kick",
    ("Woody", "teleport_Uj"): "teleport_to_enemy",
    ("Woody", "teleport_Dj"): "teleport_to_friend",
    ("Woody", "fly_crash"): "tiger_dash",
}

PLAYABLE = ["Henry", "Woody", "Davis", "Louis", "Firen", "Freeze",
            "Dennis", "Deep", "John", "Rudolf", "LouisEX"]


def label_of(name, move_input=None, entry=None):
    base = name if name is not None else f"{move_input}_{entry}"
    return re.sub(r"[^a-z0-9_]+", "_", base, flags=re.IGNORECASE)


def main():
    profiles = json.loads((HARNESS / "build" / "_profiles.json").read_text())
    current = {}   # fighter -> [{input,entry,name,option}]
    for fighter in PLAYABLE:
        key = fighter if fighter in profiles else None
        if key is None:
            current[fighter] = []
            continue
        rows = []
        for m in profiles[key]["moves"]:
            if m.get("category") != "special":
                continue
            opt = f"special_{label_of(m.get('name'), m.get('input'), m.get('entry'))}"
            rows.append({"input": m.get("input"), "entry": m.get("entry"),
                         "name": m.get("name"), "option": opt, "kind": m.get("kind")})
        current[fighter] = sorted(rows, key=lambda r: r["option"])

    # ---- proposed alias map on option keys: (fighter, old action) -> new action
    aliases = []
    for (fighter, old), new in sorted(PROPOSAL.items()):
        old_key = next((r["option"] for r in current.get(fighter, [])
                        if r["name"] == old), None)
        if old_key is None:  # fall back to label() of the raw name
            old_key = f"special_{label_of(old)}"
        aliases.append({"fighter": fighter, "old_move": old, "old_action": old_key,
                        "new_move": new, "new_action": f"special_{new}"})

    # ---- within-fighter clash check on the proposal
    clashes = []
    by_fighter = defaultdict(list)
    for a in aliases:
        by_fighter[a["fighter"]].append(a)
    for fighter, rows in by_fighter.items():
        seen = Counter(r["new_action"] for r in rows)
        for new_action, n in seen.items():
            if n > 1:
                clashes.append({"scope": "within_fighter", "fighter": fighter,
                                "new_action": new_action, "count": n})
    # cross-fighter sharing of one new name (fine per-menu, conflated if keyed by name alone)
    by_new = defaultdict(set)
    for a in aliases:
        by_new[a["new_action"]].add(a["fighter"])
    for new_action, fighters in sorted(by_new.items()):
        if len(fighters) > 1:
            clashes.append({"scope": "shared_across_fighters", "new_action": new_action,
                            "fighters": sorted(fighters)})

    # ---- occurrence sweep -------------------------------------------------
    # files to sweep (code + builders + server + docs + move tables). Skip
    # archives, vendored venvs, run logs (counted separately), and .env.
    skip_dirs = {"archive", ".venv", "__pycache__", "runs", "compile-cache",
                 "data-t5", "data-r4", "local-results", ".git", "models",
                 "smoke-loop-out", "smoke-out", "scratch-r7"}
    skip_files = {".env"}
    skip_substr = ("slice-report", "smoke-loop", "smoke-out", "/models/",
                   "scratch-r7", ".venv")
    exts = {".mjs", ".py", ".md", ".json"}
    pat_special = re.compile(r"special_[A-Za-z0-9_+\-]+")
    pat_then = re.compile(r"then_[A-Za-z0-9_+\-]+")
    pat_prefix = re.compile(r"startsWith\(\s*['\"]special_|startsWith\(\s*['\"]then_")
    pat_label = re.compile(r"`special_\$\{label\(")
    occurrences = {}   # rel path -> {special_hits, then_hits, prefix_checks, label_templates}
    baked = []         # generated artifacts (model reports etc.) with old names baked in
    hard_coded = []    # file:line spots with name-based logic
    name_logic_res = [
        re.compile(r"startsWith\(['\"]special_['\"]\)"),
        re.compile(r"startsWith\(['\"]then_['\"]\)"),
        re.compile(r"`special_\$\{label"),
        re.compile(r"special_\$\{"),
        re.compile(r"PREVENTS"),
        re.compile(r"m\.name\s*===?\s*['\"]"),
        re.compile(r"moveName:\s*['\"]"),
        re.compile(r"['\"]special_[A-Za-z0-9_+\-]+['\"]"),
        re.compile(r"Henry's|Deep's ball|fire run|blastpush"),
    ]
    search_roots = [HARNESS / "src", HARNESS / "scripts",
                     NEON, HARNESS / "build"]
    for base in search_roots:
        if not base.exists():
            continue
        for p in sorted(base.rglob("*")):
            if not p.is_file() or p.suffix not in exts:
                continue
            rel = p.relative_to(ROOT).as_posix()
            if any(s in rel for s in skip_substr):
                if "special_" in text or "then_" in text:
                    baked.append(rel)
                continue
            if any(seg in skip_dirs for seg in p.parts):
                continue
            if p.name in skip_files:
                continue
            if p.suffix == ".json" and p.name not in {"_profiles.json", "_index.json"}:
                # only the move tables; data bundles counted separately
                if "_profiles" not in p.name and "_index" not in p.name:
                    continue
            try:
                text = p.read_text(encoding="utf-8", errors="replace")
            except OSError:
                continue
            specials = pat_special.findall(text)
            thens = pat_then.findall(text)
            if not specials and not thens and "special" not in text and "then_" not in text:
                continue
            occurrences[rel] = {
                "special_hits": len(specials),
                "then_hits": len(thens),
                "distinct_special": sorted(set(specials))[:40],
                "distinct_then": sorted(set(thens))[:40],
                "prefix_checks": len(pat_prefix.findall(text)),
                "label_templates": len(pat_label.findall(text)),
            }
            for i, line in enumerate(text.splitlines(), 1):
                if any(rx.search(line) for rx in name_logic_res):
                    if len(hard_coded) < 400:
                        hard_coded.append({"file": rel, "line": i,
                                           "text": line.strip()[:220]})

    # ---- data bundles: outcome.action + option keys -----------------------
    bundles = {}
    for bundle in ["train", "val", "holdout", "val_prior", "holdout_prior"]:
        f = NEON / "data-t5" / f"{bundle}.jsonl"
        if not f.exists():
            continue
        n = 0
        acts = Counter()
        opt_special = set()
        opt_then = set()
        per_fighter_old = Counter()
        for line in f.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            n += 1
            try:
                r = json.loads(line)
            except json.JSONDecodeError:
                continue
            a = (r.get("outcome") or {}).get("action")
            if a:
                acts[a] += 1
                if a.startswith("special_") or a.startswith("then_"):
                    per_fighter_old[(r.get("character"), a)] += 1
            for k in ((r.get("questions") or {}).get("action") or {}).get("options", {}):
                if k.startswith("special_"):
                    opt_special.add(k)
                elif k.startswith("then_"):
                    opt_then.add(k)
        sp = {k: v for k, v in acts.items()
              if k.startswith("special_") or k.startswith("then_")}
        # rows whose logged action would miss the menu after a bare rename
        old_actions = {a["old_action"] for a in aliases}
        dropped = sum(v for k, v in sp.items() if k in old_actions)
        bundles[bundle] = {
            "rows": n,
            "special_then_outcome_rows": sum(sp.values()),
            "by_outcome_action": dict(sorted(sp.items(), key=lambda kv: -kv[1])),
            "distinct_option_special": sorted(opt_special),
            "distinct_option_then": sorted(opt_then),
            "rows_with_renamed_logged_action": dropped,
        }

    # ---- scored.jsonl: the full historical pool export replays ------------
    scored = {}
    sf = NEON / "data-t5" / "scored.jsonl"
    if sf.exists():
        n = 0
        acts = Counter()
        for line in sf.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            n += 1
            try:
                acts[json.loads(line).get("action", "?")] += 1
            except json.JSONDecodeError:
                continue
        sp = {k: v for k, v in acts.items()
              if k.startswith("special_") or k.startswith("then_")}
        old_actions = {a["old_action"] for a in aliases}
        scored = {"rows": n, "special_then_rows": sum(sp.values()),
                  "by_action": dict(sorted(sp.items(), key=lambda kv: -kv[1])),
                  "rows_with_renamed_logged_action":
                      sum(v for k, v in sp.items() if k in old_actions)}

    replay = {
        "score-r4.mjs": "reads jev-harness/runs/<run>/judgements.jsonl rows "
                        "(j.action under OLD names); date-gated skips on "
                        "special_teleport_Uj/special_burn_run/special_flame/special_c_foot; "
                        "attributed=false when PREVENTS matches (never rewarded); "
                        "byAction aggregates keyed by action name alone.",
        "export-r4.mjs": "markThrown(run, arena, tick) -> offer() rebuilds the "
                         "menu from CURRENT profiles; `if (!(r.action in opts)) "
                         "drop.notOnMenu` drops any historical row whose logged "
                         "action was renamed; costOf() re-reads 'MP cost N' text; "
                         "special_transform ruled out when hp>=150.",
        "build-flips*.mjs / build-counterfactuals.mjs": "moveForOptionKey(profile,key) "
                         "matches `special_${label(m)}` per fighter (fighter-scoped, "
                         "rename-safe once tables rebuild); but hard-coded keys "
                         "('special_transform','special_blastpush','special_Down_punch',...) "
                         "and m.name checks must be renamed too.",
        "build-probes-d9.mjs": "executionFor()/auditNatural() compare "
                         "judgement.action to ticks.jsonl action and scored.action "
                         "by string equality; studentAsk()/buildRowAsk() rebuild "
                         "options from current profiles (old logged picks miss).",
        "caches": "training/serve/compile-cache/* keyed by input SHAPE only "
                  "(no action names); safe. No request log is kept (fixed).",
    }

    result = {
        "generated_by": "python training/scratch-r7/rename-map/scan.py",
        "origin": {
            "first_set": "jev-harness/src/lf2data/profile.mjs:315 — "
                         "name: basic?.label ?? frames.get(target)?.name ?? null "
                         "(frame name from the parsed game data; BASIC_ATTACKS "
                         "labels punch/super_punch/jump_attack/run_attack/dash_attack "
                         "otherwise). Duplicate special names within a fighter get "
                         "`name_input` suffix a few lines below.",
            "frame_names_from": "parse.mjs reads LF2-Remastered(The Game)/resources/app/_res_data/*-r.txt; "
                                "build-move-tables.mjs (jev-harness/scripts/) runs "
                                "buildProfile() and writes jev-harness/build/_profiles.json "
                                "(move tables) + per-fighter <name>.json + _index.json.",
            "followup_names_from": "jev-harness/src/lf2data/frames.mjs:253 linkName() "
                                   "(frame name of the follow-up target, "
                                   "NOT profile.moves); "
                                   "options.mjs:1082 `then_${linkName(...)}` in "
                                   "followUpOptions(); executor/actions.mjs:339 "
                                   "followUp(name.slice(5)) executes them.",
            "option_key_built_at": [
                "jev-harness/src/state/options.mjs:826 label() sanitizes to [a-z0-9_]; "
                "meleeName:124, rangedName:137, utility:222, done-loop:355 all emit "
                "special_${label(move)}; then_ keys at :1082",
                "jev-harness/src/executor/actions.mjs:807 findSpecial() matches "
                "`special_${label(m)}` by string equality",
            ],
        },
        "scope_fighters": PLAYABLE,
        "current_per_fighter": current,
        "proposal_aliases_fighter_old_action_to_new_action": aliases,
        "proposal_clashes": clashes,
        "occurrences_per_file": occurrences,
        "baked_in_generated_artifacts": sorted(baked),
        "hard_coded_name_logic": hard_coded,
        "data_bundles_data-t5": bundles,
        "scored_jsonl": scored,
        "historical_log_replay": replay,
        "smallest_design_for_one_name_map": {
            "where_the_map_lives": "One table keyed by (fighter, old move name): "
                "a new jev-harness/src/lf2data/move-names.json "
                "{fighter, old, new} plus a label() wrapper that applies it. "
                "profile.mjs:315 applies it right where move.name is first set, "
                "so _profiles.json, offer()/options.mjs, actions.mjs, enemykit, "
                "and every builder downstream see the new name from one edit.",
            "what_reads_it": "profile.mjs (origin) -> tables.mjs profileFor() -> "
                "options.mjs label()/meleeName/rangedName/followUpOptions "
                "(then_ names need the same map on frames linkName or a "
                "then_ alias pass) -> executor/actions.mjs findSpecial + "
                "policies.mjs -> score/export/flips/probes/factschool replays; "
                "hard-coded literals (list below) read the map or become "
                "effect/input-keyed instead of name-keyed.",
            "what_must_be_regenerated": [
                "jev-harness/build/_profiles.json + <fighter>.json + _index.json "
                "(rebuild via scripts/build-move-tables.mjs)",
                "training/data-t5/*.jsonl (re-run score-r4.mjs then export-r4.mjs; "
                "old logged actions remap via the (fighter,old action)->new action "
                "alias at loadRun/build() time, else notOnMenu drops them — "
                "counts in data_bundles_data-t5.rows_with_renamed_logged_action)",
                "Fact School factschool.jsonl (factschool_gen.py generate_special_facts + "
                "then_ quiz targets at :2131-2136), probes "
                "(build-probes-d9/r8), flips (build-flips*), rule-rows, "
                "engine-targets snapshots, clash/multifact probes",
                "model retrain (r4/train_r4.py; schema/encoder are name-agnostic "
                "tokenizers, but weights learned the old strings); "
                "compile-cache is shape-keyed, no regen needed",
            ],
            "name_clash_warning": "Proposal reuses energy_blast across Davis, "
                "Dennis, Woody, John (DA_action) and Deep (blast), and leap_attack "
                "across Davis (jumphit), Deep (jump_sword_Uj) and Rudolf "
                "(jump_sword) — safe per-fighter (menus are per fighter) but "
                "conflated wherever code aggregates by action name alone "
                "(export-summary trainByAction, score-r4 byAction, any global "
                "alias map without the fighter key). No within-fighter collision "
                "in the proposal (see proposal_clashes).",
        },
    }
    OUT.write_text(json.dumps(result, indent=1, ensure_ascii=False) + "\n",
                   encoding="utf-8")
    sp_files = sum(v["special_hits"] for v in occurrences.values())
    th_files = sum(v["then_hits"] for v in occurrences.values())
    print(f"fighters={len(current)} aliases={len(aliases)} "
          f"files_with_hits={len(occurrences)} special_hits={sp_files} "
          f"then_hits={th_files} hard_coded_lines={len(hard_coded)}")
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()
