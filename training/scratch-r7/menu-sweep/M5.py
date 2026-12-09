"""Slice M5: special_* options of Dennis and Freeze (our fighter only).

Reads the 25-game paired run's judgements for the 4 games where our fighter is
Dennis or Freeze, takes each shown special_* option text (the student copy from
questions.action.criteria -- never the top-level teacher copy), splits it into
clauses, normalises numbers, counts each clause, and attaches the audit verdict.

Clause rule: split on (?<=[.!?])\\s+; split on '; ' only where both halves stand
alone (each half >=3 words with its own verb-ish token).

Writes M5.json: [{clause, option_names, count, verdict, shorter_wording,
reason, fact_kind_and_id, source_file_line, is_nudge, example_run_tick}]

Verdicts: keep / cut / shorten / threat-dependent.
Reasons: the state already shows it | Fact School already teaches it |
no decision depends on it | it repeats another clause of the same option |
needed (shorter_wording/wording notes the decision for keep/shorten).
"""
import json
import re
import sys
from pathlib import Path

WS = Path('C:/LF2-Remastered')
RUNS = {  # run -> our fighter (only games where Dennis/Freeze is OUR fighter)
    '2026-12-05T08-58-53': 'Dennis',   # Dennis vs Freeze
    '2026-12-05T09-00-10': 'Dennis',   # Dennis vs Firen
    '2026-12-05T09-01-30': 'Freeze',   # Freeze vs Louis
    '2026-12-05T09-02-53': 'Freeze',   # Freeze vs Henry
}
SRC = 'jev-harness/src/state/options.mjs'
FACT = 'training/data-t5/factschool.jsonl'

# (verdict, shorter_wording, reason, fact_kind_and_id, source, is_nudge)
# reason is one of: needed | state | factschool | nodecision | repeats
V = {
 'MP cost N.':
  ('keep', '', 'needed: which MP tier the move costs; the pick turns on affording it (and 150-MP volley follow-ups teach total cost in Fact School, the per-press cost stays here)',
   '', f'{SRC} mpLine:365', False),
 'Guard cost N.':
  ('keep', '', 'needed: whether the enemy block holds; applied against the visible enemy guard meter, which Fact School (fresh-guard outcomes) cannot do per-ask',
   '', f'{SRC} guardText:610', False),
 'Guard cost per hit N, N, N and N (N in all).':
  ('keep', '', 'needed: per-hit guard math against the visible enemy guard meter (e.g. many_foot last hit costs 60); Fact School blocked_hits teaches fresh-guard outcomes, not the per-ask meter',
   '', f'{SRC} guardText:610', False),
 'Guard cost N a shot.':
  ('keep', '', 'needed: block math per shot against the visible enemy guard meter',
   '', f'{SRC} guardText:610', False),
 'At the enemy\'s distance now it gets there about N ticks after the keys.':
  ('keep', '', 'needed: arrival timing against the current distance; turns on hitting a moving/vulnerable enemy',
   '', f'{SRC} fireText:463', False),
 'It leaves N ticks after the keys, and flies N a tick.':
  ('keep', '', 'needed: startup + ball speed; turns on leading a moving enemy and judging arrival',
   '', f'{SRC} fireText:463', False),
 'It leaves N ticks after the keys.':
  ('keep', '', 'needed: startup timing against the threat',
   '', f'{SRC} fireText:463', False),
 'It leaves N ticks after the keys':
  ('keep', '', 'needed: startup timing (first half of a semicolon sentence; the join is restored when cuts are applied)',
   '', f'{SRC} fireText:463', False),
 'its hit is live from N ticks, and flies N a tick.':
  ('keep', '', 'needed: when the hit goes live + travel speed (second half of a semicolon sentence)',
   '', f'{SRC} fireText:463', False),
 'Damage is N.':
  ('keep', '', 'needed: flat damage; turns on the damage race / trade decision',
   '', f'{SRC} moveFacts:411', False),
 'Damage is N in all.':
  ('keep', '', 'needed: total damage over the multi-hit move; turns on the damage decision',
   '', f'{SRC} moveFacts:411', False),
 'Damage is N, or N if it hits within its first N ticks out.':
  ('keep', '', 'needed: damage at this distance (close hits pay more); turns on whether to fire from far',
   '', f'{SRC} firstTicks:442 via moveFacts:411', False),
 'Damage is N per shot.':
  ('keep', '', 'needed: per-shot damage (kept because the volley sentence carrying the same number is cut as a Fact School duplicate)',
   '', f'{SRC} volleyDamage:622 via moveFacts:411', False),
 'Damage is N up close.':
  ('keep', '', 'needed: the damage number (kept because the single-band range sentence is cut; per-ask inside/beyond verdicts apply the range)',
   '', f'{SRC} peakAt:633 via moveFacts:411', False),
 'Misses if overlapping (under about N away).':
  ('keep', '', 'needed: deadzone warning; turns on not casting point-blank (the model knows current distance from state)',
   '', f'{SRC} fireText:463 via spawnDeadzone', False),
 'On the enemy as it is now, its hit only staggers it.':
  ('keep', '', 'needed: current-enemy outcome; turns on follow-up planning (another quick hit needed)',
   '', f'{SRC} hitOutcome:688 via effects', False),
 'On the enemy as it is now, its hit dizzies it.':
  ('keep', '', 'needed: current-enemy outcome; turns on follow-up planning (dizzy window)',
   '', f'{SRC} hitOutcome:688 via effects', False),
 'The enemy is N off your line: you walk into line first, before it goes off.':
  ('keep', '', 'needed: lining up costs uncounted walk time (arrival math excludes it for shots); turns on picking a homing/no-line-up move instead',
   '', f'{SRC} lineText:603', False),
 'The enemy is inside its reach now.':
  ('keep', '', 'needed: per-ask reach verdict against the current distance; turns on firing vs walking in',
   '', f'{SRC} reachText:501 FORM_TEXT branch', False),
 'The enemy is out of its reach now, so you walk in first.':
  ('keep', '', 'needed: per-ask reach verdict; turns on walking in first',
   '', f'{SRC} reachText:501 FORM_TEXT branch', False),
 'The enemy is beyond its reach now.':
  ('keep', '', 'needed: per-ask reach verdict; turns on not firing / walking in',
   '', f'{SRC} reachText:501', False),
 'The enemy is already inside its reach.':
  ('keep', '', 'needed: per-ask reach verdict; turns on striking from where you stand',
   '', f'{SRC} buildOptions melee reach:193-198', False),
 'The enemy is out of its reach, so this means closing in first.':
  ('keep', '', 'needed: per-ask reach verdict; turns on closing in first',
   '', f'{SRC} buildOptions melee reach:193-198', False),
 'You are not level with the enemy, so this needs you to line up first.':
  ('keep', '', 'needed: per-ask line-up need for melee; turns on lining up vs picking a shot',
   '', f'{SRC} buildOptions melee reach:193-198', False),
 'knocked down, you drop it, and the enemy can pick it up and use it on you.':
  ('keep', 'Knocked down, you drop it, and the enemy can pick it up and use it on you.',
   'needed: untaught loss risk; turns on the make-weapon decision vs an enemy that knocks you down (no Fact School kind teaches sword drop/pickup)',
   '', f'{SRC} UTILITY_TEXT.weapon:757', False),
 # -- cut: redundant lead-ins (owner-cited) --
 'Cast the attack.':
  ('cut', '', 'nodecision: redundant lead-in (owner 12-06: "Cast the attack ... is redundant"); the reach/line clauses carry the facts',
   '', f'{SRC} reachText:501', False),
 'Attack from where you stand.':
  ('cut', '', 'nodecision: redundant lead-in; the reach/line clauses carry the facts',
   '', f'{SRC} reachText:501 / describeMelee:828', False),
 'You may step closer to the enemy\u2019s line before casting.':
  ('cut', '', 'nodecision: permission, not a fact; the executor lines up on its own at no cost (contrast the kept misaligned clause, which warns of real uncounted walk time)',
   '', f'{SRC} lineText:603', False),
 # -- cut: Fact School duplicates (owner: remove duplication) --
 'Normal ball.':
  ('cut', '', 'factschool: ball class is trained (kind ball_class); free test: removing ball-class sentences barely changed picks (5/98)',
   'ball_class special/Dennis/chase_ball/ball_class/w0/v0', f'{SRC} ballClassText:493', False),
 'Ice ball (normal ball).':
  ('cut', '', 'factschool: ball class is trained (kind ball_class); free test: ball-class removal barely changed picks',
   'ball_class special/Freeze/ball1/ball_class/w0/v0', f'{SRC} ballClassText:493', False),
 'Enemy ice sends it back as ice.':
  ('cut', '', 'factschool: ice-turns behaviour is trained with ball class; free-test DUPES list had it as taught and picks barely changed',
   'ball_class special/Dennis/ball1/ball_class/w0/v0', f'{SRC} ballClassText:493', False),
 'Its strike sends a normal ball it touches back at the thrower.':
  ('cut', '', 'factschool: strike reflection is trained (kind ball_reflect); free test: removing it barely changed picks',
   'ball_reflect game_rule/Dennis/c_foot/ball_reflect/w0/v0', f'{SRC} ballBackText:486', False),
 'A hit freezes the enemy solid for a moment: it cannot move, block or attack.':
  ('cut', '', 'factschool: the freeze effect is trained (kind element); free test: removing "A hit freezes the enemy" barely changed picks',
   'element special/Freeze/Down_punch/element/w0/v0', f'{SRC} effects:706', False),
 'It also freezes the enemy solid.':
  ('cut', '', 'factschool: the freeze effect is trained (kind element); free test: freeze sentences barely changed picks',
   'element special/Freeze/Whirlwind/element/w0/v0', f'{SRC} effects:706', False),
 'It flies until it hits and steers itself to the enemy so it needs no lining up: N in its first N ticks out, then N.':
  ('cut', '', 'factschool: steering is trained (kind steers); the phase numbers survive in the kept Damage clause',
   'steers special/Dennis/chase_ball/steers/w0/v0', f'{SRC} reachText:501', False),
 'It flies until it hits and does the same damage at any distance.':
  ('cut', '', 'nodecision: static no-dropoff note; arrival time plus damage-at-this-distance are given and no per-ask choice turns on it (UNSURE: if the model assumes dropoff by default this would need a Fact School row instead)',
   '', f'{SRC} reachText:501', False),
 'Pressing Attack again while it fires keeps it going: N shots of N in all (N), over N ticks, for N MP (the first shot alone N).':
  ('cut', '', 'factschool: the volley (up to 4 in a row, 150 MP in all) is trained incl. continuation and total MP (kind volley); per-shot damage survives in the kept Damage clause (UNSURE: menu is the only in-ask reminder of the press-again affordance)',
   'volley special/Dennis/ball1/volley/w0/v0', f'{SRC} volleyText:653', False),
 'The N later shots hit only within about N.':
  ('cut', '', 'nodecision: static drift-range detail; the continue/stop choice turns on MP and the given range, not on 264 (UNSURE: drift range looks untaught in Fact School)',
   '', f'{SRC} volleyText:653 drift part', False),
 'Its damage drops with distance: N within about N, and nothing past that.':
  ('cut', '', 'nodecision: single static band (damage never actually drops, it ends at 218); the per-ask inside/beyond verdicts apply the range and the damage number survives in "Damage is N up close"',
   '', f'{SRC} reachText:501', False),
 'Make a weapon in your hands to fight with: Attack swings it for N (N on the run), and each hit freezes the enemy solid for a moment.':
  ('cut', '', 'factschool: swing damage 30/40-run plus freeze is trained (kinds weapon_swings, what_it_does)',
   'weapon_swings special/Freeze/Sword/weapon_swings/w0/v0', f'{SRC} UTILITY_TEXT.weapon:757', False),
 'It stays in your hands until it breaks or you drop it':
  ('cut', '', 'nodecision: weapon-persistence note; the make-weapon pick never turns on break mechanics (untaught in Fact School either way)',
   '', f'{SRC} UTILITY_TEXT.weapon:757', False),
 'Rush forward while striking, reaching about N, hitting up to N times if each connects: N at ticks N, N, N and N (fall N each), counted from the keys':
  ('cut', '', 'nodecision: static rush + tick/fall table; the rush is trained (kind what_it_does) and the applied outcome ("knock it down with the last") plus per-ask reach verdicts carry what matters -- no pick turns on tick-4-vs-11 detail (owner 12-06 questioned fall-X detail; free test: fall numbers barely changed picks)',
   '', f'{SRC} describeMelee:828 + impactsText:858 via moveFacts:411', False),
 'it keeps going until your MP runs out.':
  ('cut', '', 'factschool: held-until-MP-out duration is trained (kind duration)',
   'duration special/Dennis/c_foot/duration/w0/v0', f'{SRC} heldText:537 via describeMelee', False),
 'Strike from where you stand, reaching about N, hitting up to N times if each connects: N at ticks N, N and N (fall N each), then N at tick N (fall N), counted from the keys.':
  ('cut', '', 'factschool: the move shape is trained (kind what_it_does) and the exact ticks/damage/fall table is trained (kind dizzy_impacts); the applied per-ask outcome clause carries what matters',
   'dizzy_impacts game_rule/Dennis/many_foot/dizzy_impacts/w0/v0', f'{SRC} describeMelee:828 + impactsText:858 via moveFacts:411', False),
 'With your MP now it runs about N ticks and takes you about N across.':
  ('cut', '', 'nodecision: per-ask but no pick turns on exact run ticks/across; total damage plus reach verdicts decide',
   '', f'{SRC} runText:539', False),
 'It lands one hit per cast: the hit knocks the enemy down, so it cannot pile up hits the way a fast chaining shot does.':
  ('cut', '', 'nodecision: static contrast note against chaining shots; the one-hit damage clause states what lands',
   '', f'{SRC} moveFacts:411', False),
 # -- cut: applied-to-current-threat nudges (state + Fact School cover them) --
 'The enemy is falling, and this hit (fall N) is too weak to touch a falling body: it passes through until the enemy is up.':
  ('cut', '', 'factschool: falling shows in state (enemy doing); which moves touch a falling body is trained per move (kind falling_body_hit). NUDGE: applies the matchup for the model (tells it not to pick this vs a falling foe)',
   'falling_body_hit game_rule/Dennis/ball1/falling_body_hit/w0/v0', f'{SRC} fallingFact:25', True),
 'The enemy is falling, and this hit is strong enough to touch a falling body (fall N, over N), until it lands in N ticks.':
  ('cut', '', 'factschool: falling shows in state; per-move falling interaction is trained (kind falling_body_hit). NUDGE: applies the matchup for the model (tells it this hits a falling foe now)',
   'falling_body_hit game_rule/Dennis/chase_ball/falling_body_hit/w0/v0', f'{SRC} fallingFact:25', True),
 'The enemy is falling, and this hit is strong enough to touch a falling body (fall N, over N).':
  ('cut', '', 'factschool: as above, without a lands-in count.',
   'falling_body_hit game_rule/Dennis/chase_ball/falling_body_hit/w0/v0', f'{SRC} fallingFact:25', True),
 'The enemy is falling: only this move\'s hits with fall N can touch a falling body, until it lands in N ticks':
  ('cut', '', 'factschool: falling shows in state; "only the last hit can touch (falls 1,1,1,70)" is trained (kind falling_body_hit). NUDGE: applies the matchup for the model',
   'falling_body_hit game_rule/Dennis/many_foot/falling_body_hit/w0/v0', f'{SRC} fallingFact:25', True),
 'its hits with fall N pass through it.':
  ('cut', '', 'factschool: second half of the mixed-falling sentence; same duplicate as above.',
   'falling_body_hit game_rule/Dennis/many_foot/falling_body_hit/w0/v0', f'{SRC} fallingFact:25', True),
 'The enemy is falling: only this move\'s hits with fall N can touch a falling body':
  ('cut', '', 'factschool: as above, without a lands-in count.',
   'falling_body_hit game_rule/Dennis/many_foot/falling_body_hit/w0/v0', f'{SRC} fallingFact:25', True),
 'The enemy is frozen already, and this does not hit a frozen enemy.':
  ('cut', '', 'factschool: frozen shows in state (owner 12-06: "we know that by the state of the enemy"); missing a frozen enemy is trained (kind on_frozen). NUDGE: tells the model not to pick this now',
   'on_frozen special/Freeze/Down_punch/on_frozen/w0/v0', f'{SRC} frozenNote:799', True),
 'The enemy is frozen already: a hit from this lands but does not freeze it again.':
  ('cut', '', 'factschool: frozen shows in state; hitting-but-not-refreezing is trained (kind on_frozen). NUDGE: applies the matchup for the model',
   'on_frozen special/Freeze/ball1/on_frozen/w0/v0', f'{SRC} frozenNote:799', True),
 # -- shorten: keep the per-ask fact, drop the boilerplate tail --
 'On the enemy as it is now, its hit knocks it down, which stops its attack and buys time.':
  ('shorten', 'On the enemy as it is now, its hit knocks it down.',
   'needed: per-ask knockdown window (follow-up choice); the tail is generic boilerplate studentText already strips in the static form',
   '', f'{SRC} hitOutcome:688 via effects', False),
 'On the enemy as it is now, its N hits knock it down with the last, which stops its attack and buys time.':
  ('shorten', 'On the enemy as it is now, its N hits knock it down with the last.',
   'needed: per-ask knockdown window incl. needing all hits to connect; generic tail cut',
   '', f'{SRC} hitOutcome:688 via effects', False),
 'On the enemy as it is now, its N hits knock it down with the Nst, which stops its attack and buys time.':
  ('shorten', 'On the enemy as it is now, its N hits knock it down with the Nst.',
   'needed: per-ask knockdown window (pain-meter case); generic tail cut',
   '', f'{SRC} hitOutcome:688 via effects', False),
 'On the enemy as it is now, its N hits knock it down with the Nnd, which stops its attack and buys time.':
  ('shorten', 'On the enemy as it is now, its N hits knock it down with the Nnd.',
   'needed: per-ask knockdown window (pain-meter case); generic tail cut',
   '', f'{SRC} hitOutcome:688 via effects', False),
 'Raise a whirlwind in front of you that drifts forward to about N before it dies out: it pulls in and lifts anyone it touches, then hits them.':
  ('shorten', 'Raises a whirlwind in front of you: it pulls in and lifts anyone it touches, then hits them.',
   'needed: the pull-in-and-lift mechanic is untaught in Fact School (what_it_does teaches only drift+freeze) and predicts the effect; drift/range cut as taught + applied per-ask by reach verdicts',
   '', f'{SRC} FORM_TEXT.whirlwind:563', False),
 'The enemy is in the dance of pain for N more ticks: it cannot act or block.':
  ('shorten', 'The enemy cannot act or block for N more ticks.',
   'needed: follow-up window; "dance of pain" jargon cut to plain words',
   '', f'{SRC} painText:594', False),
 # -- threat-dependent: correctly conditional, keep as-is --
 'The enemy cannot move or block before this arrives.':
  ('threat-dependent', '', 'needed: applied arrival-vs-window timing the model cannot compute itself; correctly shown only while the window holds (NOT a nudge: a timing fact, not a matchup recommendation)',
   '', f'{SRC} buildOptions window && shotInTime:172', False),
 'The enemy is helpless right now, so this cannot be answered or blocked.':
  ('threat-dependent', '', 'needed: applied arrival-vs-window timing for melee; correctly shown only while the window holds (NOT a nudge, same reason)',
   '', f'{SRC} buildOptions window && inTime:198', False),
 'Your keys go in N ticks from now and this lands N ticks after them, before it recovers.':
  ('threat-dependent', '', 'needed: per-ask arrival math against the pain window; correctly shown only while the pain holds',
   '', f'{SRC} painText:594', False),
}

REASON_LABEL = {
    'needed': 'needed',
    'state': 'the state already shows it',
    'factschool': 'Fact School already teaches it',
    'nodecision': 'no decision depends on it',
    'repeats': 'it repeats another clause of the same option',
}


def split_clauses(text):
    parts = re.split(r'(?<=[.!?])\s+', text.strip())
    out = []
    for p in parts:
        if '; ' in p:
            halves = p.split('; ')
            def stands(h):
                if len(h.split()) < 3:
                    return False
                return bool(re.search(
                    r"\b(is|are|was|were|it|its|you|your|they|them|hits?|leaves?|flies|keeps?|runs?|takes?|knocked|drops?|breaks?|stays?|can|cannot|does|until|while|if|with|from|into|that|which|who)\b",
                    h, re.I))
            if all(stands(h) for h in halves):
                out.extend(halves)
            else:
                out.append(p)
        else:
            out.append(p)
    return [c for c in out if c]


def norm(c):
    return re.sub(r'\d+(\.\d+)?', 'N', c)


def main():
    counts, owners, examples = {}, {}, {}
    appearances = []  # (fighter, option, text) for savings math
    for run, fighter in RUNS.items():
        path = WS / 'jev-harness' / 'runs' / run / 'judgements.jsonl'
        with open(path, encoding='utf-8') as f:
            for line in f:
                r = json.loads(line)
                crit = (r.get('questions') or {}).get('action', {}).get('criteria') or {}
                for k, v in crit.items():
                    if not k.startswith('special'):
                        continue
                    key = f'{fighter}:{k}'
                    appearances.append((key, v))
                    for c in split_clauses(v):
                        n = norm(c)
                        counts[n] = counts.get(n, 0) + 1
                        owners.setdefault(n, set()).add(key)
                        examples.setdefault(n, f"{run}/tick{r['tick']}")

    # every normalised clause seen must have a verdict (fail loudly otherwise)
    missing = [n for n in counts if n not in V]
    if missing:
        print('MISSING VERDICTS:', *missing, sep='\n  ')
        sys.exit(1)

    # fact ids cited must exist
    facts = set()
    for line in open(WS / FACT, encoding='utf-8'):
        facts.add(json.loads(line)['id'])
    for n, (verdict, shorter, reason, fact, src, nudge) in V.items():
        if n not in counts:
            print('UNSEEN clause with verdict (ok if rare):', n)
        for fid in [f for f in fact.split(' ') if '/' in f]:
            if fid not in facts:
                print('MISSING FACT ID:', fid)
                sys.exit(1)

    rows = []
    for n, c in sorted(counts.items(), key=lambda x: -x[1]):
        verdict, shorter, reason, fact, src, nudge = V[n]
        label = REASON_LABEL[reason.split(':')[0]]
        rows.append({
            'clause': n,
            'option_names': sorted(owners[n]),
            'count': c,
            'verdict': verdict,
            'shorter_wording': shorter,
            'reason': f'{label} ({reason})' if reason != label else label,
            'fact_kind_and_id': fact,
            'source_file_line': src,
            'is_nudge': nudge,
            'example_run_tick': examples[n],
        })
    out = WS / 'jev-harness' / 'training' / 'scratch-r7' / 'menu-sweep' / 'M5.json'
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(rows, indent=1, ensure_ascii=False) + '\n', encoding='utf-8')

    # savings: chars removed if cuts applied (shorter substitutes; semicolon
    # halves rejoin with '; '), over the slice's 1472 option appearances
    num = re.compile(r'\d+(\.\d+)?')
    def denorm_normed(nclause):
        return nclause  # lengths measured on normalised text; N~=avg number width
    saved_chars, shown_chars = 0, 0
    for key, text in appearances:
        shown_chars += len(text)
        for c in split_clauses(text):
            n = norm(c)
            verdict, shorter = V[n][0], V[n][1]
            if verdict == 'cut':
                saved_chars += len(c) + 1  # clause + its separator space
            elif verdict == 'shorten':
                # map N back to the clause's own numbers for a fair length
                nums = num.findall(c)
                s = shorter
                for d in num.findall(' '.join(['0'] * 99)):
                    pass
                it = iter(re.findall(r'\d+(?:\.\d+)?', c))
                s = re.sub(r'N', lambda m: next(it, 'N'), shorter)
                saved_chars += max(0, len(c) - len(s))
    print(f'option appearances: {len(appearances)}, shown chars: {shown_chars}')
    print(f'saved chars: {saved_chars} (~{saved_chars/4:.0f} tokens at chars/4)')
    print(f'rows in M5.json: {len(rows)}')
    print('table (count | verdict | clause):')
    for r in rows:
        print(f"{r['count']:5d} {r['verdict']:17s} {r['clause'][:110]}")


if __name__ == '__main__':
    main()
