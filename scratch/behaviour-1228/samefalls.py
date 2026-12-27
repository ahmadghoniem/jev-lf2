"""samefalls.py <model dir>...: the same saved questions (falls with the enemy attacking or calm, close enemy attacking, a ball due) on several models: which move is on top. Behaviour-1228."""
import json,sys,random,importlib.util,collections as C,torch
sys.path.insert(0,'scratch/gaps-1227')
from price import games
random.seed(5);P=C.defaultdict(list)
G=sorted(d for d,m in games().items() if m=='t9');random.shuffle(G)
for d in G:
    c=C.Counter();L=[l for l in open(f'runs/{d}/judgements.jsonl',encoding='utf8')];random.shuffle(L)
    for l in L:
        try:j=json.loads(l)
        except Exception: continue
        s=j.get('state');o=(j.get('criteria') or {}).get('action') or {}
        if not isinstance(s,dict) or not s.get('threats') or not j.get('action'): continue
        e=s['threats'][0];D=s.get('danger') or [];g=None
        if 'flip_up' in o and 'stay_down' in o and not s['me'].get('thrown') and not D: g='fall, enemy attacking' if e['doing'] in('attacking','shooting','winding_up_attack') else 'fall, enemy calm'
        elif 'jump_attack' in o and e['distance']<=80 and e['doing'] in('attacking','winding_up_attack') and s['me'].get('guard_state')!='broken' and not D: g='close, enemy attacking'
        elif 'close_in' in o and 80<e['distance']<=200 and e['doing']=='shooting' and not D: g='enemy shooting, 81-200'
        elif 'defend' in o and 'punch' in o and any(x.get('arrives_in_ticks',99)<=20 and 'ball' in x['what'] for x in D): g='ball due'
        if g and c[g]<1 and len(P[g])<60: c[g]+=1;P[g].append((s,o))
for md in sys.argv[1:]:
    sp=importlib.util.spec_from_file_location('ve_'+md.replace('/','_').replace('-','_'),md+'/vela3_encoder.py');VE=importlib.util.module_from_spec(sp);sys.path.insert(0,md);sp.loader.exec_module(VE)
    m=VE.DecisionEncoder.load(md);m.encoder.to(torch.bfloat16);m.eval();m.cuda()
    if getattr(m,'loop',None) is not None: m.loop.k=2
    print('\n'+md.split('/')[-1])
    for g,it in P.items():
        R=[m.encode(s,{"type":"choice","instructions":"Choose what to do next in this fight.","criteria":o}) for s,o in it];n=C.Counter()
        for i in range(0,len(R),8):
            with torch.inference_mode(): Q=m.forward_recs(R[i:i+8])
            for r,p in zip(R[i:i+8],Q): n[r['names'][int(torch.as_tensor(p).argmax())]]+=1
        print(f'   {g} ({len(it)}):',', '.join(f'{k} {100*v//len(it)}%' for k,v in n.most_common(5)),flush=True)
    del m;torch.cuda.empty_cache()
