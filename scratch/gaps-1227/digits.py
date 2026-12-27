"""digits.py <model dir> <out.json> <move,move,...> [boards]: the same as curves.py in steps of 5 MP, to see whether his confidence follows the amount or the last two digits (12-28)."""
import json,sys,re,random
import torch
sys.path.insert(0,sys.argv[1]);sys.path.insert(0,'scratch/gaps-1227')
import vela3_encoder as VE
from price import games
m=VE.DecisionEncoder.load(sys.argv[1]);m.encoder.to(torch.bfloat16);m.eval();m.loop.k=2;random.seed(8);N=int(sys.argv[4]) if len(sys.argv)>4 else 8
W=sys.argv[3].split(',');P={w:[] for w in W}
for v in (75,99,100,175,275,350,375,376): print(v,m.tokenizer.convert_ids_to_tokens(m.tokenizer(f'{v} of 500',add_special_tokens=False)['input_ids']) if hasattr(m,'tokenizer') else [a for a in dir(m) if 'tok' in a],end=' ')
print()
G=[d for d,mo in games().items() if mo=='t9'];random.shuffle(G)
for d in G:
    if all(len(v)>=N for v in P.values()): break
    for l in open(f'runs/{d}/judgements.jsonl',encoding='utf8'):
        j=json.loads(l);o=(j.get('criteria') or {}).get('action') or {};s=j.get('state')
        if not isinstance(s,dict) or not s.get('threats') or s['threats'][0]['doing'] in('knocked_down','falling') or s['me'].get('stance') not in('standing','walking') or random.random()>.05: continue
        for w in W:
            if w in o and len(P[w])<N: P[w].append((s,o))
V=list(range(0,501,5));OUT={}
for w in W:
    R=[]
    for v in V:
        for s,o in P[w]:
            z=json.loads(json.dumps(s));z['me']['mp']=f'{v} of 500';R.append((v,m.encode(z,{"type":"choice","instructions":"Choose what to do next in this fight.","criteria":o})))
    c={v:[] for v in V}
    for i in range(0,len(R),16):
        with torch.inference_mode(): Q=m.forward_recs([r for v,r in R[i:i+16]])
        for (v,r),p in zip(R[i:i+16],Q): c[v].append(float(p[r['names'].index(w)]))
    OUT[w]=[(v,sum(x)/len(x)) for v,x in c.items()];json.dump(OUT,open(sys.argv[2],'w'))
    print(w,len(P[w]),' '.join(f'{v}:{100*p:.0f}' for v,p in OUT[w]),flush=True)
