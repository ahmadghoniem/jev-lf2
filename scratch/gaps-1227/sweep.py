"""sweep.py <model dir> <out.json>: the same saved asks with only our MP changed, 15 to the price and past it, for the moves picked without the MP.
Second pass with every option that costs 100 or less taken off the menu, to tell "a cheap move takes over at 100" from "81 reads as more than 350"."""
import json,sys,re,random,os
import torch
sys.path.insert(0,sys.argv[1]);sys.path.insert(0,'scratch/gaps-1227')
import vela3_encoder as VE
from price import games
m=VE.DecisionEncoder.load(sys.argv[1]);m.encoder.to(torch.bfloat16);m.eval();m.loop.k=2
if torch.cuda.is_available(): m.cuda()
W={'special_heal_self':350,'special_icicle':150,'special_explosion':300}
MP=[25,45,65,75,85,95,99,100,105,115,135,155,195,255,325,360,420,500]
random.seed(7);rows={k:[] for k in W}
for d,mo in sorted(games().items()):
    if mo!='t9': continue
    L=open(f'runs/{d}/judgements.jsonl',encoding='utf8').read().split('\n');random.shuffle(L);n={k:0 for k in W}
    for l in L:
        if not l or not any(k in l for k in W): continue
        j=json.loads(l);c=(j.get('criteria') or {}).get('action') or {}
        if not isinstance(j.get('state'),dict) or not j.get('action'): continue
        for k in W:
            if k in c and n[k]<4: n[k]+=1;rows[k].append((j['state'],c))
out={}
def probs(S,c):
    R=[]
    for s in S: R.append(m.encode(s,{"type":"choice","instructions":"Choose what to do next in this fight.","criteria":c}))
    with torch.inference_mode(): P=[]; 
    for i in range(0,len(R),6):
        with torch.inference_mode(): P+=[p for p in m.forward_recs(R[i:i+6])]
    return R,P
for k,cost in [(k,c) for k,c in W.items() if len(sys.argv)<4 or k in sys.argv[3]]:
    rs=random.sample(rows[k],min(40,len(rows[k])))
    for var in('menu as asked','no option of 100 MP or less'):
        T=[[0,0.0] for _ in MP];n=0
        for s,c in rs:
            c2=c if var=='menu as asked' else {x:t for x,t in c.items() if x==k or not (q:=re.match(r'MP cost (\d+)',t)) or int(q[1])>100}
            S=[]
            for v in MP: s2=json.loads(json.dumps(s));s2['me']['mp']=f'{v} of 500';S.append(s2)
            try:R,P=probs(S,c2)
            except VE.Unsupported: continue
            n+=1
            for i,(r,p) in enumerate(zip(R,P)):
                x=r['names'].index(k);T[i][0]+=int(p.argmax())==x;T[i][1]+=float(p[x])
        out[f'{k}|{var}']=[n,[[v,a,b/max(n,1)] for v,(a,b) in zip(MP,T)]]
        print(k,cost,var,n,' '.join(f'{v}:{a}({100*b/max(n,1):.0f}%)' for v,(a,b) in zip(MP,T)),flush=True)
        json.dump(out,open(sys.argv[2],'w'))
