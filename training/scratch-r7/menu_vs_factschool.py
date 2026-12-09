"""Does a fact in the menu text help when Fact School teaches it too? Offline, on the current student.

python -I menu_vs_factschool.py <model dir>
Asks the 98 engine-graded D9 probes (data-t5 clash + multifact) three ways and counts picks the answer key fails:
  as_is      the menu text as built;
  no_dupes   sentences Fact School also teaches removed (ball class and what each class meets, ice, fire, freeze,
             a strike sending a normal ball back);
  no_noise   sentences the owner flagged as noise removed ("Cast the attack.", the fan's drift numbers, "(fall N)").
The model was trained with these sentences, so a drop in no_dupes over-states their worth (the owner, 12-06: "ik yet
run it")."""
import collections, json, re, sys
from pathlib import Path
import torch

model = sys.argv[1]; sys.path.insert(0, model)
import vela3_encoder as VE
m = VE.DecisionEncoder.load(model); m.encoder.to(torch.bfloat16)
D = Path('C:/LF2-Remastered/jev-harness/training/data-t5')
rows = [json.loads(l) for f in ('clash-probes.jsonl', 'multifact-probes.jsonl') for l in (D / f).open(encoding='utf8')]

DUPES = [r'^Normal ball\.$', r'^Piercing ball\.$', r'^Ball-breaker\.$', r'^It goes through normal balls',
         r'^It wipes out any ball', r'^Its strike sends a normal ball', r'^Enemy ice sends it back',
         r'^A hit sets the enemy on fire\.$', r'^A hit freezes the enemy', r'^It still works when MP runs out\.$']
NOISE = [r'^Cast the attack\.$', r'^Each press fires a fan of', r'^As they come level with the enemy now']
split = lambda t: re.split(r'(?<=[.!?])\s+', t)

def strip(text, pats):
    keep = [s for s in split(text) if not any(re.search(p, s) for p in pats)]
    out = ' '.join(keep)
    return re.sub(r' \(fall \d+\)', '', out) if pats is NOISE else out

def ask(r, pats):
    q = r['questions']['action']
    opts = {k: (strip(v, pats) if pats and v else v) for k, v in q['options'].items()}
    rec = m.encode(r['state'], {'type': 'choice', 'instructions': q['instructions'], 'criteria': opts})
    p = m.forward_recs([rec])[0]; p = dict(zip(rec['names'], map(float, p)))
    return max(p, key=p.get)

out = {}
with torch.inference_mode():
    for label, pats in (('as_is', None), ('no_dupes', DUPES), ('no_noise', NOISE)):
        c = collections.Counter(); picks = {}
        for r in rows:
            pick = ask(r, pats); picks[r['id']] = pick
            fails = set(r.get('fails') or []); ung = set(r.get('ungraded') or [])
            c['n'] += 1; c['fail' if pick in fails else 'ungraded' if pick in ung else 'pass'] += 1
        out[label] = {'counts': dict(c), 'picks': picks}
        print(label, dict(c), flush=True)
base = out['as_is']['picks']
for label in ('no_dupes', 'no_noise'):
    diff = [(i, base[i], p) for i, p in out[label]['picks'].items() if p != base[i]]
    out[label]['changed'] = diff
    print(label, 'picks changed vs as_is:', len(diff))
(Path(__file__).parent / 'local-results/menu-vs-factschool.json').write_text(json.dumps(out, indent=1), encoding='utf8')
