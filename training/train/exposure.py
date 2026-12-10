"""Upper bound on presentations of any original training row."""
from collections import Counter


def exposure(rows, steps, batch):
    if not rows or steps < 0 or batch <= 0:
        raise ValueError("exposure requires rows, nonnegative steps and positive batch")
    per_pass = (len(rows) + batch - 1) // batch
    passes, remaining_steps = divmod(steps, per_pass)
    remaining_rows = min(len(rows), remaining_steps * batch)
    copies = Counter(row["id"] for row in rows)
    maximum = max(passes * count + min(count, remaining_rows) for count in copies.values())
    draws = passes * len(rows) + remaining_rows
    return per_pass, draws, maximum


def enforce(rows, steps, batch):
    per_pass, draws, maximum = exposure(rows, steps, batch)
    if maximum > 4:
        raise ValueError(f"good-move exposure exceeds 4: up to {maximum} showings per row "
                         f"({steps} steps, batch {batch}, {per_pass} steps per pass)")
    return per_pass, draws, maximum
