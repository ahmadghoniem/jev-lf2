# ctx47.py: what was flying in, where, and what the answer's option said, for each row of seen47.json
import json
D=json.load(open('scratch/audit-1226/seen47.json'))
def rd(p):
    for l in open(p,encoding='utf8'):
        try: yield json.loads(l)
        except: pass
out=[]
for n,d in enumerate(D):
    T={t['tick']:t for t in rd(f"runs/{d['run']}/ticks.jsonl") if t.get('me')};t=T[d['tick']];p=T.get(d['tick']-1,t);M=p['me']
    g=None
    for j in rd(f"runs/{d['run']}/judgements.jsonl"):
        if j.get('action')and (j.get('arrivalTick') or 10**9)<=d['tick'] and (d['tick']-j['tick'])*33.4<=250: g=j
    S=[(e.get('dataName'),e['frame'],e['x']-M['x'],e.get('y'),e['z']-M['z'],round(e.get('vx') or 0,1),e.get('id'),e.get('hp')) for e in (p.get('energy') or [])+[i for i in p.get('items') or [] if i.get('inFlight') and not i.get('carried')] if e.get('hostile')]
    foe=p['threats'][0] if p.get('threats') else {}
    print(n,d['who'],'<',foe.get('name'),d['kind'],d['pick'],'| me',M['frame'],M['doing'],M['facing'],'mp',M['mp'],'hp',M['hp'],'foe dx',foe.get('dx'),'dz',foe.get('dz'),foe.get('doing'),foe.get('activeMove'),'| ask',g['tick'],'arr',g['arrivalTick'],'at',d['tick'],g.get('disposition'),g.get('dispositionReason'),'| shots',S,'| prob',round((g['answers']['action'].get('probabilities') or {}).get(d['pick'],0),2),'def',round((g['answers']['action'].get('probabilities') or {}).get('defend',0),2))
    if n<3 or d['pick'].startswith('special'): print('     ',(g.get('criteria') or {}).get('action',{}).get(d['pick'],'')[:230]);print('     danger',json.dumps(g['state'].get('danger'))[:260])
