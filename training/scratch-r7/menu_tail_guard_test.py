"""Do two menu sentences change the student's picks? Offline, on the current student (the owner, 12-06).

python -I menu_tail_guard_test.py <model dir>
Two cuts, each against the text as built (the data-t5 rows predate round 6, so both sentences are still in them):
  no_tail   ", which stops its attack and buys time" after "knocks it down" removed (round 6 cut it untested);
  no_guard  the block's guard-rule sentence ("Stops thrown weapons and swings while ... is broken.") removed;
  both      both removed.
Scored on the 98 engine-graded D9 probes (fails by the answer key) and on data-t5 val rows that carry the sentence
(pick in the row's target). The model was trained with these sentences, so a drop over-states their worth."""
import collections, json, re, sys
from pathlib import Path
import torch

model = sys.argv[1]; sys.path.insert(0, model)
import vela3_encoder as VE
m = VE.DecisionEncoder.load(model); m.encoder.to(torch.bfloat16)
D = Path('C:/LF2-Remastered/jev-harness/training/data-t5')
probes = [json.loads(l) for f in ('clash-probes.jsonl', 'multifact-probes.jsonl') for l in (D / f).open(encoding='utf8')]
val = [json.loads(l) for l in (D / 'val.jsonl').open(encoding='utf8')]

TAIL = re.compile(r', which stops its attack and buys time')
GUARD = re.compile(r' ?Stops thrown weapons and swings while[^.]*is broken\.')
CUTS = {'as_is': (), 'no_tail': (TAIL,), 'no_guard': (GUARD,), 'both': (TAIL, GUARD)}

def text(v, pats):
    for p in pats: v = p.sub('', v)
    return v

def ask(r, pats):
    q = r['questions']['action']
    opts = {k: (text(v, pats) if v else v) for k, v in q['options'].items()}
    rec = m.encode(r['state'], {'type': 'choice', 'instructions': q['instructions'], 'criteria': opts})
    p = dict(zip(rec['names'], map(float, m.forward_recs([rec])[0])))
    return max(p, key=p.get)

has = lambda r, pat: any(v and pat.search(v) for v in r['questions']['action']['options'].values())
val_tail = [r for r in val if has(r, TAIL)]; val_guard = [r for r in val if has(r, GUARD)]
print('val rows with tail', len(val_tail), 'with guard rule', len(val_guard), flush=True)

out = {}
with torch.inference_mode():
    for label, pats in CUTS.items():
        c = collections.Counter(); picks = {}
        for r in probes:
            pick = picks[r['id']] = ask(r, pats)
            c['fail' if pick in set(r.get('fails') or []) else 'ungraded' if pick in set(r.get('ungraded') or []) else 'pass'] += 1
        for name, rows in (('val_tail', val_tail), ('val_guard', val_guard)):
            if label in ('no_tail' if name == 'val_guard' else 'no_guard',): continue
            for r in rows:
                pick = picks[name + ':' + r['id']] = ask(r, pats)
                c[name + '_hit'] += pick in r['questions']['action']['target']; c[name + '_n'] += 1
        out[label] = {'counts': dict(c), 'picks': picks}
        print(label, dict(c), flush=True)
base = out['as_is']['picks']
for label in ('no_tail', 'no_guard', 'both'):
    diff = [(i, base[i], p) for i, p in out[label]['picks'].items() if p != base[i]]
    out[label]['changed'] = diff
    print(label, 'picks changed vs as_is:', len(diff), 'of', len(out[label]['picks']))
(Path(__file__).parent / 'local-results/menu-tail-guard.json').write_text(json.dumps(out, indent=1), encoding='utf8')
