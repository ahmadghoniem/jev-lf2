# offcam.py: shots picked at an enemy off camera, on the game's own camera (100 t9 games). Whole body outside, not only his middle; the hit counted only if our own shot from this pick landed; and what the pick went with (his line, distance, what he was doing) against the other off-camera answers. -> offcam.json
import json,os,collections as C,statistics as S
from concurrent.futures import ProcessPoolExecutor
SH={'special_energy_ball','special_energy_blast','special_super_arrow','special_ice_blast','special_fire_ball','shoot'}
def rd(p):
    for l in open(p,encoding='utf8'):
        try: yield json.loads(l)
        except: pass
def one(d):
    T=[t for t in rd(f'runs/{d}/ticks.jsonl') if t.get('me') and t.get('threats')];ix={t['tick']:i for i,t in enumerate(T)};o=[]
    for j in rd(f'runs/{d}/judgements.jsonl'):
        c=(j.get('observation') or {}).get('camera');a=j.get('arena') or {};th=(a.get('threats') or [None])[0]
        if j.get('disposition')!='applied' or not c or not c.get('measured') or not th or (th.get('hp') or 0)<=0: continue
        x=th['x'];out=max(c['left']-x,x-c['right'])
        st=(j['state'].get('threats') or [{}])[0];k=ix.get(j.get('dispositionTick') or j['tick'])
        if k is None: continue
        P=(j['answers']['action'].get('probabilities') or {});ps=sum(v for q,v in P.items() if q in SH);offered=sorted(q for q in P if q in SH)
        r=dict(run=d,tick=j['tick'],who=a['me']['name'],foe=th['name'],pick=j['action'],out=out,on=st.get('on_screen'),dist=abs(x-a['me']['x']),dz=th['z']-a['me']['z'],doing=th.get('doing'),danger=len(j['state'].get('danger') or []),mp=a['me']['mp'],ps=ps,offered=offered,face=(a['me']['facing']=='right')==(x>a['me']['x']),hp=a['me']['hp'])
        if j['action'] in SH:
            me=a['me']['slot'];w=T[k:k+61];h=None;seen={e.get('objectId') for e in (T[k].get('energy') or [])+(T[k].get('items') or [])};mine=set();out2=None;trk=[]
            for t in w:
                for e in (t.get('energy') or [])+(t.get('items') or []):
                    if e.get('originalOwner')==me and e.get('objectId') not in seen and (e.get('inFlight') or 'energy' or 1): mine.add(e.get('id'))
                for v in t.get('hits') or []:
                    if h is None and v.get('victim')==th['slot'] and v.get('hitter')!=me and v.get('id') in mine and v.get('owner')==me:
                        f=next((q for q in t['threats'] if q['slot']==th['slot']),None);cc=t.get('camera') or {}
                        h=dict(after=t['tick']-T[k]['tick'],blocked=bool(v.get('blocked')),x=f['x'] if f else None,out=max(cc['left']-f['x'],f['x']-cc['right']) if f and cc else None,moved=abs(f['x']-x) if f else None,dz=f['dz'] if f else None)
            any_=w[0]['threats'][0]['hp']-min(t['threats'][0]['hp'] for t in w)
            r.update(came=bool(mine),hit=h,loss=any_)
        o.append(r)
    return o
if __name__=='__main__':
    ds=[d for d in sorted(os.listdir('runs')) if '2026-12-23T00-10'<=d<'2026-12-23T03' or d.startswith('2026-12-26T14')]
    with ProcessPoolExecutor(6) as ex: A=[x for r in ex.map(one,ds) for x in r]
    json.dump(A,open('scratch/audit-1226/offcam.json','w'))
    print('questions',len(A));
    fl=[a for a in A if a['on'] is False];print('told off screen',len(fl),'really inside (middle)',sum(a['out']<=0 for a in fl),'| truly off (middle)',sum(a['out']>0 for a in A),'whole body',sum(a['out']>40 for a in A),'of those told so',sum(a['out']>40 and a['on'] is False for a in A))
    for nm,f in(('middle out',lambda a:a['out']>0),('whole body out',lambda a:a['out']>40),('told off but on',lambda a:a['on'] is False and a['out']<=0)):
        X=[a for a in A if f(a)];Y=[a for a in X if a['pick'] in SH];H=[a for a in Y if a['hit']]
        print(nm,len(X),'shots',len(Y),'came out',sum(a['came'] for a in Y),'lost HP 2s',sum(a['loss']>0 for a in Y),'OUR shot hit',len(H),'unblocked',sum(not a['hit']['blocked'] for a in H),'still off when hit',sum((a['hit']['out'] or -1)>40 for a in H),'half off',sum((a['hit']['out'] or -1)>0 for a in H))
    X=[a for a in A if a['out']>40 and a['offered']]
    al=lambda a:abs(a['dz'])<16
    print('on his line: shots',S.mean(al(a) for a in X if a['pick'] in SH),'others',S.mean(al(a) for a in X if a['pick'] not in SH))
    for nm,k in(('line',lambda a:'on' if al(a) else 'near' if abs(a['dz'])<40 else 'far'),('dist',lambda a:min(9,int(a['dist']//100))),('doing',lambda a:a['doing']),('danger',lambda a:min(2,a['danger'])),('who',lambda a:a['who']),('facing',lambda a:a['face']),('mp',lambda a:min(4,a['mp']//100))):
        G=C.defaultdict(list)
        for a in X: G[k(a)].append(a)
        print(nm,{q:(len(v),f"{S.mean(a['pick'] in SH for a in v):.0%}",f"hit {sum(bool(a.get('hit')) for a in v)}/{sum(a['pick'] in SH for a in v)}") for q,v in sorted(G.items(),key=lambda z:str(z[0])) if len(v)>=15})
    N=[a for a in A if a['out']<=0 and a['offered'] and a['dist']>=250];print('ON camera 250+ away',len(N),f"shots {S.mean(a['pick'] in SH for a in N):.0%}",'hit',sum(bool(a.get('hit')) for a in N),'line share shots/others',S.mean(al(a) for a in N if a['pick'] in SH),S.mean(al(a) for a in N if a['pick'] not in SH))
