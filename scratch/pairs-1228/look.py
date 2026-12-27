"""look.py <dir> [train|dev]: the price and transform pairs of a draft: values per move, how many share the last two digits, how many come from two games, and the counts per family."""
import json,sys,collections as C
d,s=sys.argv[1],(sys.argv[2:] or ['train'])[0]
import os
f=f'{d}/flips-{s}-all.jsonl';R=[json.loads(l) for l in open(f,encoding='utf8')] if os.path.exists(f) else [json.loads(l) for p in ('','-projectiles') if os.path.exists(f'{d}/flips-{s}{p}.jsonl') for l in open(f'{d}/flips-{s}{p}.jsonl',encoding='utf8')]
c=C.Counter(r['family'] for r in R);print(len(R),dict(c.most_common()))
by=C.defaultdict(list)
for r in R:
    if r['family'] in('mp_unaffordable_special','louis_armour_hp'):
        m=r['margin'];by[r['names']['me'],r.get('tested_move') or r['ruled_out'][0],m['line']].append((m['fails'],m['works'],r['value_receipts']['fails'].split('/')[0]!=r['value_receipts']['works'].split('/')[0]))
n=sum(map(len,by.values()));print('price and limit pairs',n,'same last two digits',sum((a-b)%100==0 for v in by.values() for a,b,_ in v),'from two games',sum(x for v in by.values() for *_,x in v))
for k,v in sorted(by.items()): print(k,len(v),' '.join(f'{a}/{b}' for a,b,_ in sorted(v)))
