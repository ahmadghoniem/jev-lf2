"""sweep2.py <model dir> <out.json>: saved questions of the current model asked again with one fact changed: room behind him, MP, HP, and what is around when he blocks at an enemy on the floor."""
import json,sys,re,random
import torch
sys.path.insert(0,sys.argv[1]);sys.path.insert(0,'scratch/gaps-1227')
import vela3_encoder as VE
from price import games
m=VE.DecisionEncoder.load(sys.argv[1]);m.encoder.to(torch.bfloat16);m.eval();m.loop.k=2
random.seed(11);n=lambda s:int(str(s).split()[0]);cost=lambda t:int(q[1]) if (q:=re.match(r'MP cost (\d+)',str(t))) else 0
P={'run':[],'exp':[],'arrow':[],'floor':[],'palm':[]}
for d,mo in sorted(games().items()):
    if mo!='t9': continue
    L=[l for l in open(f'runs/{d}/judgements.jsonl',encoding='utf8') if l.strip()];random.shuffle(L);c=dict.fromkeys(P,0)
    for l in L:
        j=json.loads(l);o=(j.get('criteria') or {}).get('action') or {};s=j.get('state');k=j.get('action')
        if not isinstance(s,dict) or not k or not s.get('threats'): continue
        t=s['threats'][0]
        def add(x,most=2):
            if c[x]<most: c[x]+=1;P[x].append((s,o))
        if k=='run_out' and s['me']['room_behind']>=400 and not s.get('danger') and 'on_screen' not in t: add('run',1)
        if 'special_explosion' in o and t['doing'] not in('knocked_down','falling'): add('exp',4)
        if 'special_super_arrow' in o and t['doing'] not in('knocked_down','falling'): add('arrow',4)
        if k=='defend' and t['doing']=='knocked_down' and not s.get('danger') and not s.get('own_projectiles'): add('floor',2)
def ask(items):
    R=[]
    for s,o in items: R.append(m.encode(s,{"type":"choice","instructions":"Choose what to do next in this fight.","criteria":o}))
    out=[]
    for i in range(0,len(R),8):
        with torch.inference_mode(): out+=m.forward_recs(R[i:i+8])
    return [(r['names'],list(p)) for r,p in zip(R,out)]
OUT={}
def sweep(name,src,move,vals,put,N=40,drop=None):
    rs=random.sample(P[src],min(N,len(P[src])));it=[]
    for v in vals:
        for s,o in rs:
            z=json.loads(json.dumps(s));put(z,v);it.append((z,{k:t for k,t in o.items() if k==move or not drop or not 0<cost(t)<=drop}))
    A=ask(it);res=[]
    for i,v in enumerate(vals):
        B=A[i*len(rs):(i+1)*len(rs)];hit=sum(b[0][max(range(len(b[1])),key=lambda q:b[1][q])]==move for b in B);res.append((v,hit,float(sum(b[1][b[0].index(move)] for b in B)/len(B))))
    OUT[name]=[len(rs),res];print(name,len(rs),' '.join(f'{v}:{h}({100*p:.0f}%)' for v,h,p in res),flush=True);json.dump(OUT,open(sys.argv[2],'w'))
def mp(z,v): z['me']['mp']=f'{v} of 500'
def hp(z,v): z['me']['hp']=f"{v} of {z['me']['hp'].split()[-1]}";z['me']['mp']='400 of 500'
def room(z,v): z['me']['room_behind']=v
sweep('run away by room behind','run','run_out',[0,10,19,25,35,50,70,100,140,200,300,500,900],room)
sweep('explosion by MP','exp','special_explosion',[15,35,50,65,80,95,110,130,160,200,240,275,310,330,400,500],mp,drop=100)
sweep('super arrow by MP','arrow','special_super_arrow',[15,35,50,65,80,95,110,130,160,175,190,210,230,300,400,500],mp,drop=100)
sweep('explosion by HP','exp','special_explosion',[10,20,30,38,45,60,90,150,250,350,500],hp)
F=random.sample(P['floor'],min(90,len(P['floor'])))
def ch(f):
    it=[]
    for s,o in F:
        z=json.loads(json.dumps(s));o2=dict(o);f(z,o2);it.append((z,o2))
    c={}
    for nm,p in ask(it): b=nm[max(range(len(p)),key=lambda q:p[q])];c[b]=c.get(b,0)+1
    return c
def T(k,v): return lambda z,o:z['threats'][0].__setitem__(k,v)
V={'as it was':lambda z,o:None,'no own field, ice or fire around':lambda z,o:z.pop('own_objects',None),'he gets up in 60 ticks':T('hittable_in_ticks',60),'he gets up in 5 ticks':T('hittable_in_ticks',5),'he is 60 away':T('distance',60),'he is 350 away':T('distance',350),
 'he faces away':lambda z,o:T('facing',z['me']['facing'])(z,o),'he has 10 MP':T('mp','10 of 500'),'he has 400 MP':T('mp','400 of 500'),'we have full HP':lambda z,o:z['me'].__setitem__('hp','500 of 500'),'we have 60 HP':lambda z,o:z['me'].__setitem__('hp','60 of 500'),
 'we have 10 MP':lambda z,o:z['me'].__setitem__('mp','10 of 500'),'state says he stands':lambda z,o:(z['threats'][0].update(doing='standing'),z['threats'][0].pop('hittable_in_ticks',None)),'state says he walks':lambda z,o:(z['threats'][0].update(doing='walking'),z['threats'][0].pop('hittable_in_ticks',None)),
 'block not on the menu':lambda z,o:o.pop('defend')}
OUT['floor']={'n':len(F)}
for k,f in V.items(): OUT['floor'][k]=ch(f);print('floor |',k,sorted(OUT['floor'][k].items(),key=lambda x:-x[1])[:5],flush=True);json.dump(OUT,open(sys.argv[2],'w'))
