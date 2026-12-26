# shots-first-1226.py: read only, 100 t9 games (12-23, 12-26). (a) automatic blocks/steps against a shot: had the model's fresh answer been asked with that shot in view, and what was it; (b) our shots picked at a falling enemy: due before or after he lands, did they hit, did he flip up.
import json,os,re,collections as C,statistics as S
from concurrent.futures import ProcessPoolExecutor
def rd(p):
    for l in open(p,encoding='utf8'):
        try: yield json.loads(l)
        except: pass
def one(d):
    A=[];B=[];G=[];why=C.Counter()
    try: T=[t for t in rd(f'runs/{d}/ticks.jsonl') if t.get('me')];J=list(rd(f'runs/{d}/judgements.jsonl'))
    except Exception: return A,B,G,why
    ix={t['tick']:i for i,t in enumerate(T)};first={}
    J=[j for j in J if j.get('action')]
    prev=None
    for i,t in enumerate(T):
        live={(e['slot'],e.get('id')):e for e in (t.get('energy') or [])+[x for x in (t.get('items') or []) if x.get('inFlight') and not x.get('carried')] if e.get('hostile')}
        for k in list(first):
            if k not in live: del first[k]
        for k in live: first.setdefault(k,t['tick'])
        r=t.get('reflex');act=t.get('action') if r else None
        kind=None
        if r:
            s=r if isinstance(r,str) else (r.get('reason') or r.get('kind') or '')
            kind='step' if str(act).startswith('dodge') else 'shot block' if re.search('ball|weapon',s) else 'swing block' if act=='defend' else 'other'
            if prev!=kind: why[kind]+=1
        if kind in('step','shot block') and prev!=kind and live:
            near=min(live,key=lambda k:abs(live[k]['x']-t['me']['x']));f=first[near]
            got=[j for j in J if (j.get('arrivalTick') or 10**9)<=t['tick'] and (t['tick']-j['tick'])*33.4<=250]
            late=[j for j in J if f<=j['tick']<t['tick']<(j.get('arrivalTick') or 0)<=t['tick']+8 and j.get('state',{}).get('danger')]
            g=got[-1] if got else None
            seen=bool(g and g['tick']>=f and (g.get('state') or {}).get('danger'))
            w=T[i:i+31];lost=max(0,w[0]['me']['hp']-min(x['me']['hp'] for x in w))
            A.append((kind,'seen' if seen else 'late' if late else 'unseen' if g else 'none',g['action'] if seen else late[0]['action'] if late else None,t['tick']-f,lost,d,t['tick']))
        prev=kind
        for h in t.get('hits') or []:
            if h.get('victim')!=t['me']['slot'] and h.get('objectMove') and (h.get('originalOwner')==t['me']['slot']) and i:
                v=next((x for x in T[i-1]['threats'] if x['slot']==h['victim']),None)
                if v: G.append((v.get('doing'),h['objectMove'],t['me']['name'],d,t['tick']))
    for j in J:
        a=j['action'];th=((j.get('state') or {}).get('threats') or [None])[0]
        if not th or not a.startswith('special_') or not any(x.get('status')=='applied' for x in j.get('dispositions') or []): continue
        txt=((j.get('criteria') or {}).get('action') or {}).get(a) or '';m=re.search(r'gets there (?:about )?(\d+) ticks',txt)
        k=ix.get(j.get('dispositionTick') or j['tick'])
        if not m or k is None: continue
        mv=a[8:];w=T[k:k+61];me=w[0]['me']['slot'];foe=w[0]['threats'][0]['slot'] if w[0].get('threats') else None
        cast=any((t.get('activeMove') or '')==mv for t in w[:15])
        hit=sum(1 for t in w for h in t.get('hits') or [] if h.get('victim')==foe and h.get('originalOwner')==me and h.get('objectMove')==mv)
        doing=th.get('doing');flip=False;
        if doing=='falling': 
            for x in w[:45]:
                f=next((q for q in x['threats'] if q['slot']==foe),None)
                if not f: break
                if f.get('doing') in('lying_down','getting_up'): break
                if 100<=f['frame']<=109: flip=True;break
        L=th.get('lands_in_ticks');B.append((doing,None if L is None else ('late' if int(m[1])>L else 'in time'),hit>0,flip,mv,j['arena']['me']['name'],cast,d,j['tick']))
    return A,B,G,why
if __name__=='__main__':
    ds=[d for d in sorted(os.listdir('runs')) if '2026-12-23T00-10'<=d<'2026-12-23T03' or d.startswith('2026-12-26T14')]
    with ProcessPoolExecutor(6) as ex: R=list(ex.map(one,ds,chunksize=2))
    A=[x for r in R for x in r[0]];B=[x for r in R for x in r[1]];G=[x for r in R for x in r[2]];W=sum((r[3] for r in R),C.Counter())
    print('games',len(ds),'automatic moves',W)
    for k in('shot block','step'):
        X=[a for a in A if a[0]==k];print(k,len(X))
        for s in('seen','late','unseen','none'):
            Y=[a for a in X if a[1]==s]
            if Y: print('  ',s,len(Y),'ticks since shot appeared median',S.median(a[3] for a in Y),'lost',round(S.mean(a[4] for a in Y),1),C.Counter(a[2] for a in Y).most_common(16))
    print('picks at falling'); 
    for c in('in time','late',None):
        Y=[b for b in B if b[0]=='falling' and b[1]==c]
        if Y: print(' ',c,len(Y),'cast',sum(b[6] for b in Y),'hit',sum(b[2] for b in Y),'flipped',sum(b[3] for b in Y),'hit when flipped',sum(b[2] and b[3] for b in Y),C.Counter((b[5],b[4]) for b in Y if b[2]).most_common(8),[(b[7],b[8]) for b in Y if b[2]][:6])
    Y=[b for b in B if b[0]!='falling'];print(' not falling',len(Y),'hit',sum(b[2] for b in Y))
    print('our shots that hit, by what he was doing the tick before',C.Counter(g[0] for g in G).most_common(12));print(C.Counter((g[2],g[1]) for g in G if g[0]=='falling').most_common(14))
