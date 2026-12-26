# draftcheck.sh: join the draft pair files, run the selector, and print the counts next to t9's, the one-sided off-camera lines and the explosion pairs.
D=scratch/audit-1226/draft; cp $D/timing2/flips-*-timing.jsonl $D/
for s in train dev; do { cat $D/flips-$s.jsonl; for p in projectiles elements paid-cancel knowledge falls reverse-field reverse-balls edge reach landing loop offscreen hold count timing; do cat $D/flips-$s-$p.jsonl; done; } > $D/flips-$s-all.jsonl || echo MISSING; done
python -I training/train/select_flips.py $D > $D/select.log; echo "select $?"
python - <<'P'
import json,collections as C,sys
sys.path[:0]=['training/train'];from select_flips import teaches_block,raised
d='scratch/audit-1226/draft/';rep=json.load(open(d+'flip-families.json'));print('missing',rep['missing'],'lowers block',rep['lowers_block_only'],'overnight',{s:sum(v.values()) for s,v in rep['overnight'].items()})
for s in('train','dev'):
    old=C.Counter(json.loads(l)['family'] for l in open(f'training/data-t9/flips-{s}-all.jsonl',encoding='utf8'))
    R=[json.loads(l) for l in open(d+f'flips-{s}-all.jsonl',encoding='utf8')];c=C.Counter(r['family'] for r in R)
    print(s,len(R),'t9',sum(old.values()),{k:(old[k],c[k]) for k in sorted(set(c)|set(old),key=lambda k:-c[k])})
    print(' over-limit retired',C.Counter(json.loads(l)['family'] for l in open(d+f'flips-{s}-retired.jsonl',encoding='utf8') if 'limit on the overnight' in l))
    one=C.Counter()
    for r in R:
        a,b=[[t.get('on_screen',True) for t in r[x]['state']['threats']] for x in 'AB']
        if a!=b and not r['family'].startswith('offscreen') and len(a)==len(b): one[r['family']]+=1
    print(' one-sided off-camera',dict(one),'block raised %.1f%%'%(100*sum(map(teaches_block,R))/len(R)))
    p=C.Counter(m for r in R for m in raised(r));print(' most raised',[(m,round(100*n/len(R),1)) for m,n in p.most_common(4)])
    E=[r for r in R if 'special_explosion' in raised(r)];print(' explosion raised',len(E),'far',sum(r['A']['state']['threats'][0]['distance']>93 for r in E),'lowered only',sum('special_explosion' in r['ruled_out'] and bool(r.get('bad_only')) for r in R))
    print(' price pairs',dict(C.Counter(r['tested_move'][8:] for r in R if r.get('tested_move') and r['family']=='mp_unaffordable_special')))
P
