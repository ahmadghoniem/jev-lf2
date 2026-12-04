# A prototype of the trim on already built rows (measurement only): never read by the pipeline.
import re, sys
R = [
 (r"(Guard cost \d+): a fresh block holds, and the blocked hit does a tenth of its damage\.", r"\1."),
 (r"(Guard cost \d+): if the enemy blocks it with a fresh guard, the block breaks and the enemy staggers; the blocked hit still does a tenth of its damage\.", r"\1."),
 (r"(Guard cost \d+ a shot): a fresh block holds; once a shot lands, the next blocked one breaks the block\. A blocked shot does a tenth of its damage\.", r"\1."),
 (r"(Guard cost 0): a block costs the guard nothing, and the blocked hit does a tenth of its damage\.", r"\1."),
 (r"(Guard cost per hit [^:\"]*): a fresh block holds until its (\w+) hit, which breaks it and staggers the enemy; a blocked hit does a tenth of its damage\.", r"\1: its \2 hit breaks a fresh block."),
 (r"(Guard cost per hit [^:\"]*): a fresh block holds through all of them; a blocked hit does a tenth of its damage\.", r"\1."),
 (r"(Guard cost per hit [^:\"]*): its (\w+) hit goes through a block; a blocked hit does a tenth of its damage\.", r"\1: its \2 hit goes through a block."),
 (r"Normal ball\. It and an enemy normal ball or thrown weapon wipe each other out; a piercing ball or a ball-breaker wipes it out and flies on\.(?: An enemy ice ball flies on through it and turns it to ice, sending it back at you\.)?", "Normal ball."),
 (r"Normal ball\. It flies on through an enemy normal ball, which turns to ice and flies back at its thrower \(Firen's fire ball and it wipe each other out\); a thrown weapon and it wipe each other out; a piercing ball or a ball-breaker wipes it out and flies on\.", "Normal ball."),
 (r"(Its (?:strike|swing) sends a normal ball it touches back at the thrower(?:, turned to ice)?) \([^)]*\)\.", r"\1."),
]
for src, dst in zip(sys.argv[1::2], sys.argv[2::2]):
    t = open(src, encoding="utf8").read()
    for p, r in R:
        t, n = re.subn(p, r, t); print(n, p[:60])
    open(dst, "w", encoding="utf8", newline="\n").write(t)
