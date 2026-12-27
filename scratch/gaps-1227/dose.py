# dose.py: MP pairs and what they bought. Per special (t8 at step 160, t9 at step 360): price pairs shown, pairs that raise the move for another reason,
# pick rate with the MP (appetite), pick rate short of it; then per 25-MP band, pairs in the band against the leak there.
import json,re,collections as C,sys
sys.path.insert(0,'scratch/gaps-1227')
K=C.Counter({tuple(r[:-1]):r[-1] for r in json.load(open('scratch/gaps-1227/price.json'))})
n=lambda s:int(str(s).split()[0])
def pairs(p):
    price=C.Counter();up=C.Counter()
    for l in open(p+'/flips-train-all.jsonl',encoding='utf8'):
        r=json.loads(l);bad,good=(r['B'],r['A']) if r['bad_side']=='B' else (r['A'],r['B'])
        for k in r['ruled_out']:
            q=re.match(r'MP cost (\d+)',str(bad['options'].get(k,'')))
            if not q: continue
            c=int(q[1]);x=(bad['state']['me']['name'],k[8:])
            if n(bad['state']['me']['mp'])<c<=n(good['state']['me']['mp']): price[x]+=1
            elif not r.get('bad_only'): up[x]+=1
    return price,up
for mo,p,show in(('step160','training/data-t8',160*16/2705),('t9','training/data-t9',360*16/2502)):
    pr,up=pairs(p);rows=[]
    for (nm,mv,c) in {k[1:4] for k in K if k[0]==mo}:
        s=lambda w,B:sum(K[mo,nm,mv,c,b,w] for b in B);B=['1-24','25-60','61-150','151+']
        ok=s('asks',['ok']);sh=s('asks',B[1:])
        if ok<15 or sh<100: continue
        app=s('picks',['ok'])/ok;lk=s('picks',B[1:])/sh
        rows.append((pr[nm,mv]*show,up[nm,mv]*show,app,lk,nm,mv,c,s('picks',B[1:]),sh))
    print('==',mo,'showings per pair %.2f'%show)
    for r in sorted(rows,key=lambda r:-r[3]): print(f'{r[4]} {r[5]} {r[6]}: price showings {r[0]:.0f}, raised elsewhere {r[1]:.0f}, with MP {100*r[2]:.0f}%, 25+ short {100*r[3]:.2f}% ({r[7]}/{r[8]}), ratio {r[3]/max(r[2],1e-9):.3f}')
    for nme,key,bins in(('price showings',0,[0,1,15,25,35,99]),('raised-elsewhere showings per price showing',None,[0,.5,2,5,999]),('appetite with MP',2,[0,.05,.15,.3,1.01])):
        print(' by',nme)
        for a,b in zip(bins,bins[1:]):
            X=[r for r in rows if a<=(r[key] if key is not None else r[1]/max(r[0],1))<b]
            if X: print(f'   {a}-{b}: {len(X)} moves, leak {100*sum(r[7] for r in X)/sum(r[8] for r in X):.2f}%, moves over 1%: {sum(r[3]>.01 for r in X)}')
