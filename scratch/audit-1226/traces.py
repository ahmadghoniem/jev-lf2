# traces.py: real executions of each (fighter, pick) of seen47.json in the t9 games since 12-19: per tick our frame, x along the pick's direction, y, own shots out -> traces.json; and Firen's explosion picks by MP and distance.
import json,os,collections as C
from concurrent.futures import ProcessPoolExecutor
D=json.load(open('scratch/audit-1226/seen47.json'));NEED={(d['who'],d['pick']) for d in D}
def rd(p):
    for l in open(p,encoding='utf8'):
        try: yield json.loads(l)
        except: pass
def one(d):
    out=[];ex=[]
    try: who=json.load(open(f'runs/{d}/manifest.json'))['character']
    except Exception: return out,ex
    want={p for w,p in NEED if w==who}
    if not want: return out,ex
    try:
        J=[j for j in rd(f'runs/{d}/judgements.jsonl') if j.get('action') in want or j.get('action')=='special_explosion']
        T=[t for t in rd(f'runs/{d}/ticks.jsonl') if t.get('me') and t.get('threats')]
    except Exception: return out,ex
    ix={t['tick']:i for i,t in enumerate(T)}
    for j in J:
        k=ix.get(j.get('dispositionTick') or -1)
        if j['action']=='special_explosion':
            i=k if k is not None else ix.get(j['tick'])
            if i is not None:
                f=T[i]['threats'][0];w=T[i:i+25];ex.append((T[i]['me']['mp'],T[i]['me']['hp'],abs(f['dx']),j.get('disposition'),any(t['me'].get('activeMove')=='explosion' for t in w),max(0,w[0]['threats'][0]['hp']-min(t['threats'][0]['hp'] for t in w if t['threats'])),d,T[i]['tick'],f['doing']))
        if k is None or j.get('disposition')!='applied': continue
        w=T[k:k+46];M=w[0]['me'];f=w[0]['threats'][0];s=1 if f['dx']>=0 else -1
        tr=[]
        for t in w:
            m=t['me']
            if tr and (m['hp']<w[0]['me']['hp']-3 or t.get('source')=='reflex'): break
            own=[(e.get('dataName'),e['frame'],(e['x']-M['x'])*s,round((e.get('vx') or 0)*s,1)) for e in (t.get('energy') or [])+[i for i in t.get('items') or [] if i.get('inFlight')] if e.get('originalOwner')==M['slot'] and (e.get('spawnTick') or 0)>=0 and e.get('objectId') not in seen0(w[0])]
            tr.append((m['frame'],round((m['x']-M['x'])*s,1),round(m['y'],1),1 if (m['facing']=='right')==(s>0) else -1,own[:4],t.get('action')))
        out.append((who,j['action'],w[0]['me']['frame'],M['mp'],abs(f['dx']),d,w[0]['tick'],tr))
    return out,ex
def seen0(t): return {e.get('objectId') for e in (t.get('energy') or [])+(t.get('items') or [])}
if __name__=='__main__':
    ds=[d for d in sorted(os.listdir('runs')) if d>='2026-12-19']
    with ProcessPoolExecutor(6) as ex: R=list(ex.map(one,ds,chunksize=4))
    O=[x for r in R for x in r[0]];json.dump(O,open('scratch/audit-1226/traces.json','w'))
    print(C.Counter((o[0],o[1]) for o in O))
    E=[x for r in R for x in r[1]];json.dump(E,open('scratch/audit-1226/explosion.json','w'))
    print('explosion picks',len(E),'MP under 300',sum(e[0]<300 for e in E),'came out',sum(e[4] for e in E),'hurt',sum(e[5]>0 and e[4] for e in E))
    print('dist of those that came out',sorted((round(e[2]),e[5]) for e in E if e[4]));print('disp',C.Counter((e[3],e[0]>=300) for e in E))
