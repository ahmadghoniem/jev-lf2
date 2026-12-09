"""Compare paired replay output and report reconstructed close-call candidates."""
import collections
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
one = json.loads((HERE / 'loop-depth-k1.json').read_text(encoding='utf8'))
two = json.loads((HERE / 'loop-depth-k2.json').read_text(encoding='utf8'))
counts = collections.Counter()
by_move = collections.Counter()
for left, right in zip(one['results'], two['results'], strict=True):
    assert (left['run'], left['tick']) == (right['run'], right['tick'])
    if left['error'] or right['error']:
        counts['failed'] += 1
        continue
    a, b = left['answer'], right['answer']
    counts['paired'] += 1
    changed = a['choice'] != b['choice']
    counts['different'] += changed
    if changed:
        by_move[(a['choice'], b['choice'])] += 1
    if right['logged_pick']:
        counts['logged_answer'] += 1
        counts['k2_agrees_logged'] += b['choice'] == right['logged_pick']
    current = right['setup_candidate']
    if not current:
        continue
    counts['setup_candidates'] += 1
    if right['logged_pick'] != b['choice']:
        counts['setup_k2_changed_from_log'] += 1
        continue
    if current not in a['probabilities'] or current not in b['probabilities']:
        counts['setup_old_move_absent'] += 1
        continue
    if current == a['choice'] or current == b['choice']:
        counts['setup_old_move_top'] += 1
        continue
    counts['close_call_comparable'] += 1
    keep_one = a['probabilities'][current] >= 0.5 * a['probabilities'][a['choice']]
    keep_two = b['probabilities'][current] >= 0.5 * b['probabilities'][b['choice']]
    counts['close_call_different'] += keep_one != keep_two

result = {'counts': dict(counts), 'changed_picks': [
    {'k1': key[0], 'k2': key[1], 'count': value} for key, value in by_move.most_common()],
    'limits': 'Setup candidates use saved tick actions and key edges. These do not record setup state or change reason. '
              'They are an approximation and cannot reconstruct the change-triggered hold.'}
(HERE / 'loop-depth-comparison.json').write_text(json.dumps(result, indent=2), encoding='utf8')
print(json.dumps(result, indent=2))
