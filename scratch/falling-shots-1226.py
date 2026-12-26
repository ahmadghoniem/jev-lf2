# falling-shots-1226.py: read only, every game since 10-22 (sealed left out): our shot specials picked at a falling enemy, by whether the menu's arrival number was after his landing, and whether he lost HP to it; shots of ours that hit a body already falling or burning; how often an enemy's fall ends in a flip and what shots of ours in flight then did.
import json,os,re,sys,collections as C
from concurrent.futures import ProcessPoolExecutor
sys.path.insert(0,'scratch')
from importlib import import_module
rd=import_module('shots-first-1226').rd
FALL=set(range(180,192));BURN=set(range(203,207))
def ours(t,h): return h.get('hitter')!=t['me']['slot'] and h.get('hitter') not in {x['slot'] for x in t['threats']} and (h.get('originalOwner',h.get('owner')) in (None,t['me']['slot'])) and h.get('owner') in (None,t['me']['slot'])
def shot(t,s): return any(h.get('victim')==s and ours(t,h) for h in t.get('hits') or [])
def state(t,s):
    f=next((q for q in t['threats'] if q['slot']==s),None);return '?' if not f else 'falling' if f['frame'] in FALL else 'flipping or landing' if 100<=f['frame']<=109 or f['frame'] in(212,215,219) else 'up: '+str(f.get('doing'))
def one(d):
    try: return one_(d)
    except (KeyError,TypeError) as e: return d,[],[],[],False
def one_(d):
    B=[];G=[];F=[]
    try:
        T=[t for t in rd(f'runs/{d}/ticks.jsonl') if t.get('me') and t['me'].get('slot') is not None and t.get('threats') and all('frame' in x and 'slot' in x for x in t['threats'])]
        J=[j for j in rd(f'runs/{d}/judgements.jsonl') if str(j.get('action') or '').startswith('special_') or j.get('action')=='shoot']
    except Exception: return d,B,G,F,False
    ix={t['tick']:i for i,t in enumerate(T)};log=any(t.get('hits') for t in T)
    for j in J:
        th=((j.get('state') or {}).get('threats') or [None])[0]
        if not th or th.get('doing')!='falling': continue
        a=j['action'];txt=str((((j.get('criteria') or {}).get('action')) or ((j.get('questions') or {}).get('action') or {}).get('criteria') or {}).get(a) or '')
        m=re.search(r'(?:gets there|arrives|reaches)[^.]*?(\d+) ticks',txt);L=th.get('lands_in_ticks')
        ok=j.get('disposition')=='applied' or any(x.get('status')=='applied' for x in j.get('dispositions') or []) or 'disposition' not in j
        k=ix.get(j.get('dispositionTick') or j.get('arrivalTick') or j['tick'])
        if k is None or not m or not ok: continue
        w=T[k:k+61];foe=w[0]['threats'][0]['slot'];mv=a.replace('special_','')
        hp=[next((q['hp'] for q in t['threats'] if q['slot']==foe),None) for t in w];hp=[x for x in hp if x is not None]
        hurt=any(b<a_-8 for a_,b in zip(hp,hp[1:]))
        hit=next((state(w[n-1],foe) for n in range(1,len(w)) if n>=int(m[1])-8 and shot(w[n],foe)),False) if log else None
        flip=False
        for x in w[:50]:
            f=next((q for q in x['threats'] if q['slot']==foe),None)
            if not f or f['frame'] in range(230,232): break
            if 100<=f['frame']<=109: flip=True;break
        B.append((str(w[0]['me'].get('name')),mv,'late' if L is not None and int(m[1])>L else 'in time' if L is not None else '?',hurt,hit,flip,d,j['tick']))
    for i in range(1,len(T)):
        for h in T[i].get('hits') or []:
            if h.get('victim')!=T[i]['me']['slot'] and ours(T[i],h):
                v=next((x for x in T[i-1]['threats'] if x['slot']==h['victim']),None)
                if v: G.append((str(T[i]['me'].get('name')),str(h.get('objectMove') or h.get('source') or h.get('id')),'falling' if v['frame'] in FALL else 'burning' if v['frame'] in BURN else 'other',d,T[i]['tick']))
    p={}
    for i,t in enumerate(T):
        for f in t['threats']:
            s=f['slot'];q=p.get(s)
            if q in FALL and 100<=f['frame']<=109:
                own=[e for e in (t.get('energy') or [])+[x for x in t.get('items') or [] if x.get('inFlight')] if not e.get('hostile') and e.get('owner',t['me']['slot'])==t['me']['slot']]
                w=T[i:i+40];hp=[next((y['hp'] for y in z['threats'] if y['slot']==s),None) for z in w];hp=[x for x in hp if x is not None]
                hs=any(shot(z,s) for z in w) if log else None
                F.append(('flip',bool(own),any(b<a-8 for a,b in zip(hp,hp[1:])),hs))
            elif q in FALL and f['frame'] in(230,231): F.append(('lie',None,None,None))
            p[s]=f['frame']
    return d,B,G,F,log
if __name__=='__main__':
    no=set(json.load(open('training/split-final.json'))['sealed'])
    ds=[d for d in sorted(os.listdir('runs')) if d>='2026-10-22' and d[:2]=='20' and d not in no and os.path.isdir('runs/'+d)]
    with ProcessPoolExecutor(6) as ex: R=list(ex.map(one,ds,chunksize=8))
    print('games',len(R),'with hit log',sum(r[4] for r in R))
    B=[b for r in R for b in r[1]];G=[g for r in R for g in r[2]];F=[f for r in R for f in r[3]]
    for c in('in time','late','?'):
        for fl in(False,True):
            Y=[b for b in B if b[2]==c and b[5]==fl];Z=[b for b in Y if b[4] is not None]
            print(c,'flipped' if fl else 'no flip',len(Y),'lost HP in 2 s',sum(b[3] for b in Y),'| logged',len(Z),'hit by our shot',C.Counter(b[4] for b in Z if b[4]),C.Counter((b[0],b[1]) for b in Y if b[3]).most_common(4))
    print('shot hits on',C.Counter(g[2] for g in G));print(C.Counter((g[0],g[1],g[2]) for g in G if g[2]!='other').most_common(16))
    X=C.defaultdict(list)
    for g in G:
        if g[2]!='other': X[g[3]].append(g[4])
    print('games with most',sorted(((len(v),k,v[:6]) for k,v in X.items()),reverse=True)[:5])
    print('falls',C.Counter(f[0] for f in F));
    for o in(True,False):
        Y=[f for f in F if f[0]=='flip' and f[1]==o];Z=[f for f in Y if f[3] is not None];print('flip, our shot already in flight' if o else 'flip, none in flight',len(Y),'lost HP within 40 ticks',sum(f[2] for f in Y),'| logged',len(Z),'hit by our shot',sum(f[3] for f in Z))
