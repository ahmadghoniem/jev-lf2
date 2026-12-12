"""Structured source-moment extraction for flip pairs, shared by the selection
ownership rule (train/select_flips.py) and its independent postcondition
(scripts/check-data.py). Council lf2-final-review round 6 (Neon item 1, Sol
"Source moments repeat"): normalizing pair ids to game + tick finds extra rows
shared across families, so a pair claims every game/tick its boards rest on.

What a pair claims:
- its id, in both formats (`run/tick`, and `family:run:tick` for the families
  whose builder prefixes the family name);
- the structural run + tick of an evidence object, anywhere it is nested
  (evidence.A / evidence.B / evidence.base, belt-and-braces for any deeper
  {run, tick} pair), so the opposite board's moment is claimed too;
- the evidence ticks that are glued to their run in a sibling field, or that
  name a different run: evidence.a_tick / evidence.b_tick (against
  evidence.run) and the explicit donor fields evidence.donor_run /
  evidence.donor_tick (chaser_vs_melee);
- its donor provenance for a non-scalar family: every run/tick in
  value_receipts (melee_out_of_reach works/fails, the knowledge HP donor) and
  in `why` (families whose builder names the donor only in prose, e.g.
  ice_ball_converts_ours, incoming_piercing_vs_our_normal).

A genuine scalar donor is exempt: its value_receipts/`why` name the donor
moment, but the family's only diff is a state.me.hp / state.me.mp line (or the
HP-derived run-length option text those lines drive, explosion_low_hp's
special_fire_run/special_inferno), so one donor moment legitimately serves many
pairs and must not be claimed by each of them. The exemption drops only the
donor text; the id and evidence (the main board claim) are always kept, even
when the same donor name also appears in `why`.

Exempt families (owner): mp_unaffordable_special, explosion_low_hp,
heal_full_hp, louis_armour_hp. Everything here is derived from the row, never
from a whole-JSON regex, and never from a blind len(diff) == 1.
"""
import json
import re

RUN = r"20\d\d-\d\d-\d\dT\d\d-\d\d-\d\d"
# The id and the donor prose glue run and tick with either separator; both
# separators occur in ids (`run/tick` and `family:run:tick`).
_GLUED_RE = re.compile(rf"({RUN})[/:](\d+)")

# Families whose pairs are decided by a scalar HP/MP line a real donor moment
# supplies, and the derived option text that line drives (explosion's
# fire_run/inferno run length prints "with your MP now it runs N ticks").
SCALAR_FAMILIES = {"mp_unaffordable_special", "explosion_low_hp",
                   "heal_full_hp", "louis_armour_hp"}
SCALAR_STATE_PREFIXES = ("state.me.hp", "state.me.mp")
SCALAR_DERIVED_OPTIONS = {"options.special_fire_run", "options.special_inferno"}


def glued_moments(text):
    """Every run/tick glued in `text` (an id, a receipt, a why string)."""
    return {(m.group(1), int(m.group(2))) for m in _GLUED_RE.finditer(text or "")}


def _walk_struct(node, out):
    """Every {run: str, tick: number} object, at any depth."""
    if isinstance(node, dict):
        run, tick = node.get("run"), node.get("tick")
        if isinstance(run, str) and isinstance(tick, (int, float)) and not isinstance(tick, bool):
            out.add((run, int(tick)))
        for value in node.values():
            _walk_struct(value, out)
    elif isinstance(node, list):
        for value in node:
            _walk_struct(value, out)


def is_scalar_donor(row):
    """True when a scalar-donor family's row differs only by its HP/MP line
    (plus the run-length option text that line drives): its value_receipts and
    `why` name a donor moment that many pairs share, so it is not claimed."""
    if row.get("family") not in SCALAR_FAMILIES:
        return False
    diffs = row.get("diff") or []
    if not diffs:
        return False
    for path in diffs:
        if path in SCALAR_DERIVED_OPTIONS:
            continue
        if any(path == prefix or path.startswith(prefix + ".") for prefix in SCALAR_STATE_PREFIXES):
            continue
        return False
    return True


def piercing_swallowed(row):
    """True when an our_piercing_vs_breaker row proves the real rule on both
    boards: on the good board our piercing ball goes on while the foe's normal
    ball stops (meet_ours 'goes_on', meet_theirs 'stops', B1+B2 rank
    piercing > normal), and on the bad board the breaker swallows our ball
    (meet_ours 'stops', meet_theirs 'goes_on', B1+B2 rank breaker > piercing).
    A breaker_trade row (both 'stops', B4) or any other meet shape is refused:
    the owner requires the actual piercing-swallowed on both, not a trade.
    """
    a = ((row.get("evidence") or {}).get("A") or {}).get("meet") or {}
    b = ((row.get("evidence") or {}).get("B") or {}).get("meet") or {}
    good = any(v.get("meet_ours") == "goes_on" and v.get("meet_theirs") == "stops"
               for v in a.values())
    bad = any(v.get("meet_ours") == "stops" and v.get("meet_theirs") == "goes_on"
              for v in b.values())
    return good and bad


def claimed_moments(row):
    """The set of (run, tick) a pair rests on. See the module docstring."""
    refs = glued_moments(row.get("id"))
    evidence = row.get("evidence")
    if isinstance(evidence, (dict, list)):
        _walk_struct(evidence, refs)
    if isinstance(evidence, dict):
        run = evidence.get("run")
        if isinstance(run, str):
            for key in ("a_tick", "b_tick"):
                tick = evidence.get(key)
                if isinstance(tick, (int, float)) and not isinstance(tick, bool):
                    refs.add((run, int(tick)))
        donor_run, donor_tick = evidence.get("donor_run"), evidence.get("donor_tick")
        if isinstance(donor_run, str) and isinstance(donor_tick, (int, float)) \
                and not isinstance(donor_tick, bool):
            refs.add((donor_run, int(donor_tick)))
    if is_scalar_donor(row):
        return refs
    refs |= glued_moments(row.get("why"))
    receipts = row.get("value_receipts")
    if receipts:
        refs |= glued_moments(json.dumps(receipts, ensure_ascii=False))
    return refs
