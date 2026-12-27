"""altmenu.py <model dir>: questions where he picked a move he couldn't pay for, asked again with the option saying what he has, how much is missing, or with every unpayable move off the menu (12-28)."""
import json,sys,re,random,collections as C
import torch
sys.path.insert(0,sys.argv[1]);sys.path.insert(0,'scratch/gaps-1227')
import vela3_encoder as VE
from price import games
m=VE.DecisionEncoder.load(sys.argv[1]);m.encoder.to(torch.bfloat16);m.eval();m.loop.k=2;random.seed(3)
cost=lambda t:int(q[1]) if (q:=re.match(r'MP cost (\d+)',str(t))) else 0
bad=[];ok=[]
for d,mo in sorted(games().items()):
    if mo!='t9': continue
    for l in open(f'runs/{d}/judgements.jsonl',encoding='utf8'):
        if '"special_' not in l: continue
        j=json.loads(l);o=(j.get('criteria') or {}).get('action') or {};s=j.get('state');k=j.get('action')
        if not isinstance(s,dict) or k not in o or not str(k).startswith('special_') or not cost(o[k]): continue
        (bad if cost(o[k])-int(s['me']['mp'].split()[0])>5 else ok).append((s,o,k))
print('picked without the MP',len(bad),'with it',len(ok),flush=True);bad=random.sample(bad,min(240,len(bad)));ok=random.sample(ok,240)
def ch(kind,s,o):
    mp=int(s['me']['mp'].split()[0]);out={}
    for k,t in o.items():
        c=cost(t)
        if c and kind=='have': t=re.sub(r'^MP cost (\d+)\.',rf'MP cost \1, you have {mp}.',t)
        if c>mp and kind=='short': t=re.sub(r'^MP cost (\d+)\.',rf'MP cost \1, {c-mp} MP short.',t)
        if c>mp and kind=='hide': continue
        out[k]=t
    return out
for name,S in (('picked without the MP',bad),('picked with the MP',ok)):
    for kind in ('as it was','have','short','hide'):
        R=[m.encode(s,{"type":"choice","instructions":"Choose what to do next in this fight.","criteria":ch(kind,s,o)}) for s,o,k in S];un=same=0;c=C.Counter()
        for i in range(0,len(R),8):
            with torch.inference_mode(): P=m.forward_recs(R[i:i+8])
            for (s,o,k),r,p in zip(S[i:i+8],R[i:i+8],P):
                b=r['names'][max(range(len(p)),key=lambda q:float(p[q]))];un+=cost(o[b])-int(s['me']['mp'].split()[0])>5;same+=b==k;c[b if not b.startswith('special_') else 'a special']+=1
        print(name,'|',kind,'| still can\'t pay',un,'of',len(S),'| same pick',same,'|',c.most_common(5),flush=True)
