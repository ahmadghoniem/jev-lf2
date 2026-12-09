"""python -I training/scratch-r7/owner_words.py [--since 2026-11-21]"""
import glob, json, os, re, subprocess, sys
from datetime import datetime

SINCE = sys.argv[sys.argv.index("--since") + 1] if "--since" in sys.argv else "2026-11-21"
RECALL = "C:/Users/Ahmed Ibrahim/Documents/GitHub/skills/skills/recall/scripts/recall.py"
FEEDBACK = os.path.expanduser("~/.hypermark/feedback")
OUT = "C:/LF2-Remastered/jev-harness/training/reviews/owner-words.md"
LF2_PROJECTS = ("jev-harness", "lf2-remastered", "neon-plan")
SKIP = ("/hypermark", "<bash-input>", "<bash-stdout>", "<bash-stderr>", "<command-", "<task-notification", "[SYSTEM NOTIFICATION",
        "<system-reminder>", "Base directory for this skill", "This session is being continued", "<local-command",
        "[Request interrupted")
PASSAGE = 320

items = []

for f in glob.glob(f"{FEEDBACK}/*/index.jsonl"):
    project = os.path.basename(os.path.dirname(f))
    for line in open(f, encoding="utf8"):
        try:
            r = json.loads(line)
        except ValueError:
            continue
        if r.get("decision") != "feedback" or r.get("ts", "") < SINCE:
            continue
        if project not in LF2_PROJECTS and "LF2" not in (r.get("transcript") or ""):
            continue
        for a in r.get("annotations") or []:
            text = (a.get("text") or "").strip()
            if not text:
                continue
            passage = (a.get("originalText") or "").strip()
            local = datetime.fromisoformat(r["ts"].replace("Z", "+00:00")).astimezone().strftime("%Y-%m-%d %H:%M")
            items.append((local, "Hypermark" + (f", session {r['session'][:8]}" if r.get("session") else ""),
                          passage, text))

recent = subprocess.run([sys.executable, "-I", RECALL, "recent", "-n", "80"], capture_output=True, text=True, encoding="utf8").stdout
sessions = []
for m in re.finditer(r"^([0-9a-f]{8})\s+(\d{4}-\d\d-\d\d) \d\d:\d\d → (\d{4}-\d\d-\d\d)", recent, re.M):
    if m.group(3) >= SINCE:
        sessions.append(m.group(1))
sessions.append("3bb7ae7e")
seen = set()
for sid in dict.fromkeys(sessions):
    out = subprocess.run([sys.executable, "-I", RECALL, "show", sid, "--prompts", "--max", "1000000"],
                         capture_output=True, text=True, encoding="utf8").stdout
    blocks = re.split(r"^(L\d+) you (\d{4}-\d\d-\d\d \d\d:\d\d):\n", out, flags=re.M)
    for i in range(1, len(blocks) - 2, 3):
        ln, ts, body = blocks[i], blocks[i + 1], blocks[i + 2]
        if ts < SINCE:
            continue
        body = re.sub(r"\[cut at .*?\]\s*$", "", body.strip()).strip()
        body = re.sub(r"<pasted_content[^>]*>(.*?)</pasted_content[^>]*>",
                      lambda m: f"[pasted text, {len(m.group(1))} characters]", body, flags=re.S)
        if not body or body.startswith(SKIP) or body.lower() == "continue" or body in seen:
            continue
        seen.add(body)
        items.append((ts, f"chat, {sid}:{ln[1:]}", "", body))

items.sort(key=lambda x: x[0])
with open(OUT, "w", encoding="utf8") as w:
    w.write(f"# The owner's own words on the LF2 work, since {SINCE} (generated)\n\n")
    w.write("Verbatim, oldest first: Hypermark comments with the passage of Claude's message they answered, and chat\n"
            "messages. Rebuild with `python -I training/scratch-r7/owner_words.py`; do not edit by hand. A later comment\n"
            "can overrule an earlier one, so read to the end of a topic. Reviewers: check the docs and the code against\n"
            "these words, not against Claude's summaries of them, and quote any place where the intent was missed, cut\n"
            "short or gone beyond.\n")
    day = None
    for ts, src, passage, text in items:
        if ts[:10] != day:
            day = ts[:10]; w.write(f"\n## {day}\n")
        w.write(f"\n**{ts[11:]}** ({src})\n")
        if passage:
            p = passage if len(passage) <= PASSAGE else passage[:PASSAGE] + " ..."
            w.write("> On: " + p.replace("\n", "\n> ") + "\n\n")
        w.write(text.rstrip() + "\n")
print(f"wrote {OUT}: {len(items)} items, {sum(1 for i in items if i[1].startswith('Hypermark'))} Hypermark comments")
