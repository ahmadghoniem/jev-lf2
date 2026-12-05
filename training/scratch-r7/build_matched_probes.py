"""Join held-out pair situations to the corresponding Fact School questions."""
import json
from pathlib import Path

BUILD = Path(__file__).resolve().parent / 'round2-build'
ORIGINAL = Path(__file__).resolve().parents[1] / 'data-t5'


def read(path):
    with path.open(encoding='utf8') as file:
        return [json.loads(line) for line in file if line.strip()]


def main():
    facts = read(BUILD / 'facts' / 'test.jsonl')
    pairs = (read(BUILD / 'flips-dev-all.jsonl')
             + [row for row in read(BUILD / 'flips-dev-retired.jsonl') if row['family'] == 'flute_lift']
             + [row for row in read(BUILD / 'flips-dev-extra.jsonl')
                if row['family'] == 'incoming_piercing_vs_our_normal']
             + [row for row in read(ORIGINAL / 'flips-dev-retired.jsonl') if row['family'] == 'thrown_fall'])
    wanted = {
        'incoming_piercing_vs_our_normal': ('ball_class_clash',),
        'flute_lift': ('lift_no_flip',),
        'thrown_fall': ('throw_landing', 'rule_fall'),
    }
    probes = []
    for pair in pairs:
        family = pair['family']
        if family not in wanted:
            continue
        selected = [row for row in facts if row['kind'] in wanted[family]]
        if family == 'incoming_piercing_vs_our_normal':
            selected = [row for row in selected if row['move'] == 'normal_vs_piercing']
        if family == 'thrown_fall':
            selected = [row for row in selected if row['kind'] == 'throw_landing'
                        or row['move'] in ('knockdown_landing_damage', 'flip_air_invulnerable')]
        probes.append({'id': pair['id'], 'run': pair['run'], 'family': family,
                       'verification': pair.get('verification', 'existing_pair'),
                       'facts': [{'id': row['id'], 'question': row['questions']['fact']} for row in selected],
                       'A': pair['A'], 'B': pair['B'],
                       # A throw's landing charge alone cannot decide whether the fighter should flip.
                       'ruled_out': [] if family == 'thrown_fall' else pair['ruled_out'],
                       'bad_side': None if family == 'thrown_fall' else pair['bad_side']})
    out = BUILD / 'matched-probes.jsonl'
    with out.open('w', encoding='utf8', newline='\n') as file:
        for row in probes:
            file.write(json.dumps(row, ensure_ascii=False) + '\n')
    for family in wanted:
        print(family, sum(row['family'] == family for row in probes))
    print('missing facts', sum(not row['facts'] for row in probes))


if __name__ == '__main__':
    main()
