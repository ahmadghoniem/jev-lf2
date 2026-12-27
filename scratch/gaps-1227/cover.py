# cover.py: does the draft teach where the mistakes are? For the number lessons: values on the losing board of the draft pairs against the values of the live mistakes (t9).
import json,re,sys,collections as C
sys.path.insert(0,'scratch/gaps-1227')
from price import games
from concurrent.futures import ProcessPoolExecutor
n=lambda s:int(str(s).split()[0])
def one(a):
    d,mo=a;o=[]
    if mo!='t9': return o
    for l in open(f'runs/{d}/judgements.jsonl',encoding='utf8'):
        try:j=json.loads(l)
        except Exception: continue
        s=j.get('state');k=j.get('action');c=(j.get('criteria') or {}).get('action') or {}
        if not isinstance(s,dict) or not s.get('threats') or not k: continue
        t=s['threats'][0];mp=n(s['me']['mp']);hp=n(s['me']['hp'])
        for m,cost in(('special_heal_self',350),('special_explosion',300),('special_icicle',150)):
            if k==m and mp<cost: o.append((m,mp))
        if k=='special_transform' and s['me']['name']=='Louis' and hp>=150: o.append(('louis',hp))
        if k=='run_out' and s['me']['room_behind']<200: o.append(('room',s['me']['room_behind']))
        if t.get('on_screen') is False: o.append(('off',t['distance']));
        if t.get('on_screen') is False and (k in('run_out','shoot') or k.startswith('special_') ): o.append(('offbad',t['distance']))
    return o
def hist(v,e):
    h=C.Counter(next(x for x in reversed(e) if y>=x) for y in v);return ' '.join(f'{x}:{h[x]}' for x in e)
if __name__=='__main__':
    with ProcessPoolExecutor(6) as ex: L=[r for x in ex.map(one,games().items(),chunksize=4) for r in x]
    D=[json.loads(l) for l in open('scratch/audit-1226/draft/flips-train-all.jsonl',encoding='utf8')]
    bg=lambda r:(r['B'],r['A']) if r['bad_side']=='B' else (r['A'],r['B'])
    M=[0,25,50,75,100,125,150,175,200,250,300]
    for m in('special_heal_self','special_explosion','special_icicle'):
        P=[bg(r) for r in D if r['family']=='mp_unaffordable_special' and m in r['ruled_out']]
        print(m,'live',hist([v for a,v in L if a==m],M),'\n   draft losing',hist([n(b['state']['me']['mp']) for b,g in P],M),'\n   draft winning side MP',sorted(n(g['state']['me']['mp']) for b,g in P))
    H=[150,200,250,300,350,400,450,500];P=[bg(r) for r in D if r['family']=='louis_armour_hp']
    print('louis live',hist([v for a,v in L if a=='louis'],H),'draft losing',hist([max(150,n(b['state']['me']['hp'])) for b,g in P],H),'winning HP',sorted(n(g['state']['me']['hp']) for b,g in P)[::6])
    R=[0,10,20,40,60,80,120,160];P=[bg(r) for r in D if r['family']=='run_out_at_edge'];print('room live',hist([v for a,v in L if a=='room'],R),'draft',hist([b['state']['me']['room_behind'] for b,g in P],R))
    O=[0,200,300,380,520,700,1000];print('off camera live',hist([v for a,v in L if a=='off'],O),'wrong picks',hist([v for a,v in L if a=='offbad'],O),'draft',hist([b['state']['threats'][0]['distance'] for r in D if r['family']=='offscreen_no_attack' for b in[bg(r)[0]]],O))
    P=[bg(r) for r in D if r['family']=='melee_out_of_reach'];print('reach moves',C.Counter(m for r in D if r['family']=='melee_out_of_reach' for m in r['ruled_out']))
