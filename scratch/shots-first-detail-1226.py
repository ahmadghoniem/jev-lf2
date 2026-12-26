# shots-first-detail-1226.py: follow-up of shots-first-1226.py: what the 47 differing answers were and lost; automatic steps/blocks that began while a special was in force; what hits an enemy 80+ behind Firen's fire run.
import os,sys,collections as C,statistics as S
sys.path.insert(0,'scratch')
import importlib;m=importlib.import_module('shots-first-1226')
ds=[d for d in sorted(os.listdir('runs')) if '2026-12-23T00-10'<=d<'2026-12-23T03' or d.startswith('2026-12-26T14')]
from concurrent.futures import ProcessPoolExecutor
def f(d):
    A=m.one(d)[0];T=[t for t in m.rd(f'runs/{d}/ticks.jsonl') if t.get('me')];ix={t['tick']:i for i,t in enumerate(T)};o=[];h=[]
    for a in A:
        i=ix[a[6]];p=T[i-1];o.append((a[0],a[1],a[2],a[4],str(p.get('action')) if p.get('source') not in('reflex','idle') else None,bool((p.get('exec') or {}) ) ,str(p.get('dispatchedKeys')),p['me'].get('doing')))
    if T[0]['me'].get('name')=='Firen':
        for i in range(1,len(T)):
            t=T[i];M=t['me']
            for x in t.get('hits') or []:
                if x.get('victim')==M['slot']: continue
                run=[u for u in T[max(0,i-1):i+1] if 255<=u['me']['frame']<=261]
                if run:
                    v=next((q for q in T[i-1]['threats'] if q['slot']==x['victim']),None)
                    if v and (v['x']-M['x'])*(1 if M['facing']=='right' else -1)<=-80: h.append((x.get('hitter')==M['slot'],x.get('id'),str(x.get('objectMove'))))
    return o,h
if __name__=='__main__':
    with ProcessPoolExecutor(6) as ex: R=list(ex.map(f,ds))
    O=[x for r in R for x in r[0]]
    D=[x for x in O if x[1]=='seen' and x[2]!='defend'];B=[x for x in O if x[1]=='seen' and x[2]=='defend']
    print('seen, different',len(D),'lost mean',S.mean(x[3] for x in D),C.Counter(x[2] for x in D));print('seen, block',len(B),'lost',S.mean(x[3] for x in B))
    for k in('shot block','step'):
        X=[x for x in O if x[0]==k];s=[x for x in X if str(x[4]).startswith('special_')];print(k,len(X),'began while a special was in force',len(s),C.Counter((x[4],x[7]) for x in s).most_common(14))
    print('80+ behind the fire run, hit by himself / by an object',C.Counter(x for r in R for x in r[1]))
