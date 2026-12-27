"""share.py: the pick shares of the present and the December 12 model in the same kinds of moment, first question of a spell, with HP lost and dealt in 1.5 s (behaviour-1228)."""
import json,sys,collections as C,statistics as S
sys.path.insert(0,'scratch/gaps-1227')
from price import games
from concurrent.futures import ProcessPoolExecutor
def one(a):
    d,mo=a;o=[]
    if mo not in('t9','step160'): return o
    K={};last={}
    for l in open(f'runs/{d}/ticks.jsonl',encoding='utf8'):
        try:q=json.loads(l)
        except Exception: continue
        if q.get('me') and q.get('threats'): K[q['tick']]=(q['me']['hp'],q['threats'][0]['hp'])
    for l in open(f'runs/{d}/judgements.jsonl',encoding='utf8'):
        try:j=json.loads(l)
        except Exception: continue
        s=j.get('state');k=j.get('action');O=(j.get('criteria') or {}).get('action') or {};t=j.get('tick')
        if not isinstance(s,dict) or not s.get('threats') or not k or t not in K or t+45 not in K: continue
        e=s['threats'][0];x=e['distance'];g=None
        if 'flip_up' in O and 'stay_down' in O and not s['me'].get('thrown'): g='fall'
        elif 'land_dash_toward' in O: g='landing'
        elif 'jump_attack' in O and s['me'].get('guard_state')=='broken': g='broken guard'
        elif 'jump_attack' in O and x<=80 and e['doing'] in('attacking','winding_up_attack'): g='within 80, enemy attacking'
        elif 'jump_attack' in O and x<=80 and e['doing'] in('standing','walking','recovering','blocking'): g='within 80, enemy calm'
        elif 'close_in' in O and 80<x<=200 and e['doing']=='shooting': g='81-200, enemy shooting'
        if g and t-last.get(g,-99)>=12: last[g]=t;o.append((g,mo,k,K[t][0]-K[t+45][0],K[t][1]-K[t+45][1]))
    return o
if __name__=='__main__':
    with ProcessPoolExecutor(6) as ex:R=[r for x in ex.map(one,games().items(),chunksize=4) for r in x]
    G=C.Counter(r[:2] for r in R)
    for g in dict.fromkeys(r[0] for r in R):
        print(f"\n{g}: t9 {G[g,'t9']}, Dec 12 {G[g,'step160']}")
        for k,_ in C.Counter(r[2] for r in R if r[0]==g).most_common(6):
            print(f'   {k:22}',' | '.join((lambda v:f"{mo} {len(v):4} {100*len(v)/max(1,G[g,mo]):3.0f}% lost {S.mean(r[3] for r in v):5.1f} dealt {S.mean(r[4] for r in v):5.1f}" if v else f'{mo}    0')([r for r in R if r[:3]==(g,mo,k)]) for mo in('t9','step160')))
    F=lambda d:[json.loads(l) for l in open(d+'/flips-train-all.jsonl',encoding='utf8')]
    for d in('training/data-t8','training/data-t9','scratch/pairs-1228/draft'):
        P=F(d);fam=C.Counter(r['family'] for r in P if 'jump_attack' in r['ruled_out'] and not r.get('bad_only'));m=[r for r in P if r['family']=='melee_out_of_reach' and 'jump_attack' in r['ruled_out']]
        gd=[r['A' if r['bad_side']=='B' else 'B']['state']['threats'][0]['distance'] for r in m];doing=C.Counter(r['A' if r['bad_side']=='B' else 'B']['state']['threats'][0]['doing'] for r in m)
        print(d,'jump attack raised by',dict(fam),'| good board: distance median',S.median(gd) if gd else None,dict(doing.most_common(5)))
        o=[r for r in P if r['family']=='own_ball'];print('   own_ball',len(o),'other board has a ball',sum(any('ball' in x['what'] for x in (r['A']['state'].get('danger') or [])) for r in o),'due within 20',sum(any(x.get('arrives_in_ticks',99)<=20 for x in (r['A']['state'].get('danger') or [])) for r in o))
