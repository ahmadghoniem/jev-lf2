# movecount.py: price pairs per move in data-t9, the 12-26 draft and the 12-27 draft (any pair that rules the move out), and the values of the three moves he picks unpaid.
import json,collections as C
J=lambda p:[json.loads(l) for l in open(p,encoding='utf8')]
F=['training/data-t9','scratch/audit-1226/draft','scratch/gaps-1227/draft'];n=lambda s:int(str(s).split()[0])
t,o,w=[C.Counter((r['names']['me'],m) for r in J(p+'/flips-train-all.jsonl') if r['family']=='mp_unaffordable_special' for m in set(r['ruled_out'])) for p in F]
print('fewer than 8 now, or gone (t9, 12-26, now)',[(k[0]+' '+k[1],t[k],o[k],w[k]) for k in sorted(set(t)|set(o)|set(w)) if w[k]<min(8,max(t[k],o[k]))])
R=J(F[2]+'/flips-train-all.jsonl')
for m in('special_heal_self','special_explosion','special_icicle'):
    X=[r for r in R if m in r['ruled_out'] and r['family']=='mp_unaffordable_special'];b=[(r['A'],r['B']) if r['bad_side']=='A' else (r['B'],r['A']) for r in X]
    print(m,len(X),'games',len({r['run'] for r in X}),'no',sorted(n(a['state']['me']['mp']) for a,_ in b),'yes',sorted(n(g['state']['me']['mp']) for _,g in b))
print('price pairs',sum(r['family']=='mp_unaffordable_special' for r in R),'all',len(R))
