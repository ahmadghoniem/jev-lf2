import json, sys, time, torch
sys.path.insert(0, r'C:/LF2-Remastered/jev-harness/training/r4/smoke-model')
from vela3_encoder import DecisionEncoder
rows = [json.loads(l) for l, _ in zip(open(r'C:/LF2-Remastered/jev-harness/training/data-r4/val.jsonl', encoding='utf8'), range(3))]
m = DecisionEncoder.load(r'C:/LF2-Remastered/jev-harness/training/r4/smoke-model')
print('lookup on:', m.lookup, 'device', m.device)
recs = []
for r in rows:
    q = r['questions']['action']
    recs.append(m.encode(r['state'], {"type": "choice", "instructions": q['instructions'], "criteria": q['options']}))
print('tokens per ask', [len(x['ids']) for x in recs])
t = time.time(); p_on = m.forward_recs(recs); print('ms per ask', round((time.time() - t) * 1000 / 3))
a, ps, valid = m.last_lookup; print('attention', tuple(a.shape))
m.lookup = False; p_off = m.forward_recs(recs)
print('max prob diff with fresh head', max(abs(x - y).max() for x, y in zip(p_on, p_off)))
for r, rec, p in zip(rows, recs, p_on):
    top = sorted(zip(rec['names'], p), key=lambda x: -x[1])[:3]; print(r['outcome']['action'], r['kind'], [(n, round(float(v), 2)) for n, v in top])
