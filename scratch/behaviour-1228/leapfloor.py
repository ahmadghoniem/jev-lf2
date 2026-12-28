"""leapfloor.py <model dir>: saved questions where the leap follow-up was picked with the enemy up, asked again with only him on the floor (same menu). Does he leave it by himself?"""
import json,sys,torch,collections as C
sys.path[:0]=[sys.argv[1],'scratch/gaps-1227']
import vela3_encoder as VE
from price import games
m=VE.DecisionEncoder.load(sys.argv[1]);m.encoder.to(torch.bfloat16);m.eval();m.cuda();m.loop.k=2
P=[]
for d,mo in games().items():
    if mo!='t9': continue
    for l in open(f'runs/{d}/judgements.jsonl',encoding='utf8'):
        if 'then_leap_attack' not in l: continue
        j=json.loads(l);s=j.get('state')
        if j.get('action')=='then_leap_attack' and isinstance(s,dict) and s['threats'][0]['doing'] not in('knocked_down','falling'): P.append((s,j['criteria']['action'],s['me']['name']))
def down(s):
    z=json.loads(json.dumps(s));t=z['threats'][0];t.update(doing='knocked_down',vulnerable=False,hittable_in_ticks=36)
    for k in('move','takes_effect_in','hits_in_ticks','open_ticks','lands_in_ticks'): t.pop(k,None)
    return z
for name,f in(('enemy up',lambda s:s),('enemy on the floor',down)):
    R=[m.encode(f(s),{"type":"choice","instructions":"Choose what to do next in this fight.","criteria":o}) for s,o,_ in P];n=C.Counter();pr=0
    for i in range(0,len(R),8):
        with torch.inference_mode(): Q=m.forward_recs(R[i:i+8])
        for r,p in zip(R[i:i+8],Q): n[r['names'][int(torch.as_tensor(p).argmax())]]+=1;pr+=float(p[r['names'].index('then_leap_attack')])
    print(name,len(P),n.most_common(6),f'leap {100*pr/len(P):.0f}% sure')
