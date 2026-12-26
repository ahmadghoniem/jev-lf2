# john.py: t9 games since 12-19: (a) John's automatic blocks and steps while his own field stands between him and the shot; (b) his shots picked with his own field standing in front on his row; (c) specials picked without the MP (or Louis's transform above 150 HP), per move.
import json,os,re,collections as C
from concurrent.futures import ProcessPoolExecutor
def rd(p):
    for l in open(p,encoding='utf8'):
        try: yield json.loads(l)
        except: pass
def fields(t):
    M=t['me'];return [e for e in t.get('energy') or [] if e.get('id')==200 and 60<=e['frame']<=69 and (e.get('originalOwner')==M['slot'] or e.get('group')==M.get('team'))]
def one(d):
    a=[];b=[];c=C.Counter()
    try: who=json.load(open(f'runs/{d}/manifest.json'))['character'];J=[j for j in rd(f'runs/{d}/judgements.jsonl') if j.get('action')]
    except Exception: return a,b,c
    for j in J:
        k=j['action']
        if not k.startswith('special_'): continue
        m=j['arena']['me'];t=((j.get('criteria') or {}).get('action') or {}).get(k) or '';q=re.match(r'MP cost (\d+)',t);ok=True
        if q and m['mp']<int(q[1]) and 'still works' not in t: ok=False
        if 'only works below 150 HP' in t and m['hp']>=150: ok=False
        c[(m['name'],k[8:],ok)]+=1
    if who!='John': return a,b,c
    T=[t for t in rd(f'runs/{d}/ticks.jsonl') if t.get('me')];ix={t['tick']:i for i,t in enumerate(T)};prev=None
    for i,t in enumerate(T):
        r=t.get('source')=='reflex';act=t.get('action') if r else None
        if r and act!=prev and i:
            p=T[i-1];M=p['me'];S=[e for e in (p.get('energy') or [])+[x for x in p.get('items') or [] if x.get('inFlight') and not x.get('carried')] if e.get('hostile') and 'x' in e]
            F=[f for f in fields(p) if abs(f['z']-M['z'])<16]
            if S:
                s=min(S,key=lambda e:abs(e['x']-M['x']))
                cov=[f for f in F if (s['x']-M['x'])*(f['x']-M['x'])>0 and abs(f['x']-M['x'])<abs(s['x']-M['x']) and abs(s['z']-f['z'])<16]
                a.append((bool(cov),act,s.get('dataName'),d,t['tick']))
        prev=act
    for j in J:
        k=j['action']
        if k not in('special_energy_blast','special_energy_disk','special_chasing_disk') and not k.endswith('disk'): continue
        i=ix.get(j.get('dispositionTick') or -1)
        if i is None: continue
        t=T[i];M=t['me'];f=t['threats'][0];s=1 if f['dx']>=0 else -1
        b.append((any(abs(q['z']-M['z'])<16 and 0<(q['x']-M['x'])*s for q in fields(t)),k,j.get('disposition'),d,t['tick']))
    return a,b,c
if __name__=='__main__':
    ds=[d for d in sorted(os.listdir('runs')) if d>='2026-12-19']
    with ProcessPoolExecutor(6) as ex: R=list(ex.map(one,ds,chunksize=4))
    A=[x for r in R for x in r[0]];B=[x for r in R for x in r[1]];K=sum((r[2] for r in R),C.Counter())
    print('auto moves for a shot',len(A),'own field between',sum(x[0] for x in A),C.Counter(x[1:3] for x in A if x[0]),[x[3:] for x in A if x[0]][:12])
    print('John shots',len(B),'through own field',sum(x[0] for x in B),C.Counter(x[1:3] for x in B if x[0]),[x[3:] for x in B if x[0]][:12])
    tot=C.Counter();bad=C.Counter()
    for (n,m,ok),v in K.items(): tot[n,m]+=v;bad[n,m]+=0 if ok else v
    for k,v in bad.most_common(16): print(k,v,'of',tot[k])
