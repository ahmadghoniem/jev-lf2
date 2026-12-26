# steps.py: automatic steps off a shot's line in 100 t9 games: would the shot in flight have missed had he stood still (|dz| 16+ at its arrival), and did it hit him after the step.
import json,os,collections as C
from concurrent.futures import ProcessPoolExecutor
from offcam import rd
def one(d):
    T=[t for t in rd(f'runs/{d}/ticks.jsonl') if t.get('me')];o=[];prev=-99
    for i,t in enumerate(T):
        if t.get('source')!='reflex' or not str(t.get('action')).startswith('dodge') or i==0: continue
        if t['tick']-prev<=6: prev=t['tick'];continue
        prev=t['tick'];p=T[i-1];M=p['me'];L={}
        for k in range(i-1,min(len(T),i+26)):
            for e in (T[k].get('energy') or [])+[x for x in T[k].get('items') or [] if x.get('inFlight') and not x.get('carried')]:
                if e.get('hostile') and (k<=i or e['objectId'] in L): L.setdefault(e['objectId'],[]).append((k-i,e['x'],e['z'],e.get('id'),e.get('vx') or 0))
        hit=next(((T[k]['tick']-t['tick'],h) for k in range(i,min(len(T),i+26)) for h in T[k].get('hits') or [] if h.get('victim')==M['slot'] and h.get('id') in {v[0][3] for v in L.values()}),None)
        miss=None
        if hit:
            c=[v for v in L.values() if v[0][3]==hit[1]['id']];v=min(c,key=lambda v:abs(v[-1][0]-hit[0])*1000+abs(v[-1][1]-T[min(len(T)-1,i+hit[0])]['me']['x']));miss=abs(v[-1][2]-M['z'])
        o.append((d,t['tick'],M['name'],hit and hit[0],hit and hit[1].get('move'),hit and bool(hit[1].get('blocked')),miss,M['hp'],T[min(len(T)-1,i+26)]['me']['hp'],T[i+hit[0]]['me']['z']-M['z'] if hit and i+hit[0]<len(T) else None))
    return o
if __name__=='__main__':
    ds=[d for d in sorted(os.listdir('runs')) if '2026-12-23T00-10'<=d<'2026-12-23T03' or d.startswith('2026-12-26T14')]
    with ProcessPoolExecutor(6) as ex: A=[x for r in ex.map(one,ds) for x in r]
    H=[a for a in A if a[3] is not None];print('step spells',len(A),'then hit by such a shot',len(H),'blocked',sum(a[5] for a in H),'would have missed had he stood',sum(a[6]>=16 for a in H))
    for a in H: print(a)
