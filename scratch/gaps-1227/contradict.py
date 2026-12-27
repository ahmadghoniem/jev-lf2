# contradict.py: draft pairs whose losing side is a real, unedited moment where he really picked the ruled-out move, and what happened next (first look, not the final list).
import json,collections as C
n=lambda s:int(str(s).split()[0])
D='scratch/audit-1226/draft/';W=[]
for s in('train','dev'):
    for l in open(D+f'flips-{s}-all.jsonl',encoding='utf8'):
        r=json.loads(l);b=r['bad_side'];ref=(r.get('boards') or {}).get(b) or {}
        if r.get('good_only') or not ref.get('run') or ref.get('tick') is None: continue
        W.append((ref['run'],ref['tick'],s,r['family'],r['ruled_out'],r[b]['state'],r['id']))
by=C.defaultdict(list)
for w in W: by[w[0]].append(w)
T=C.Counter();out=[]
for run,ws in by.items():
    try: J={}; 
    except Exception: continue
    try:
        for l in open(f'runs/{run}/judgements.jsonl',encoding='utf8'):
            try:j=json.loads(l)
            except Exception: continue
            J[j.get('tick')]=j
    except FileNotFoundError: T['no file']+=len(ws);continue
    K=None
    for _,t,s,f,ruled,st,i in ws:
        T['checked']+=1;j=J.get(t)
        if not j or not j.get('arena') or not j['arena'].get('threats'): T['moment not a question']+=1;continue
        me,fo=j['arena']['me'],j['arena']['threats'][0];x=st['threats'][0]
        if n(st['me']['mp'])!=int(me['mp']) or n(st['me']['hp'])!=int(me['hp']) or abs(x['distance']-fo['gap'])>2 or x['name']!=fo['name'] or n(x['hp'])!=int(fo['hp']): T['losing side is edited']+=1;continue
        T['real losing side']+=1
        if j.get('action') not in ruled: continue
        T['he picked the ruled-out move']+=1
        if K is None:
            K={}
            for l in open(f'runs/{run}/ticks.jsonl',encoding='utf8'):
                try:q=json.loads(l)
                except Exception: continue
                if q.get('me') and q.get('threats'): K[q['tick']]=(q['me']['hp'],q['threats'][0]['hp'])
        a=K.get(t) or K.get(t+1);e=next((K[t+d] for d in(45,46,44,40) if t+d in K),None)
        if not a or not e: T['no ticks after']+=1;continue
        dealt,lost=a[1]-e[1],a[0]-e[0]
        out.append((f,s,i,j['action'],dealt,lost,j.get('disposition')));T['enemy lost over 5 HP in 1.5 s']+=dealt>5
print(T);F=C.defaultdict(lambda:[0,0])
for o in out: F[o[0]][0]+=1;F[o[0]][1]+=o[4]>5
print(sorted(F.items(),key=lambda x:-x[1][0]))
for o in out:
    if o[4]>5: print(o)
