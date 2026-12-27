# nearest.py: (a) unpaid special picks (t9) by how far, in MP, the nearest "can't pay" pair of that move stood; (b) John's shots with his own field ahead: field distance, number of fields,
# enemy off the row; how far fields really stand; (c) what he picks with a broken guard and how often "wait" is picked at all.
import json,re,sys,collections as C
sys.path.insert(0,'scratch/gaps-1227')
from price import games
from concurrent.futures import ProcessPoolExecutor
n=lambda s:int(str(s).split()[0])
def pairs():
    D=C.defaultdict(list)
    for l in open('training/data-t9/flips-train-all.jsonl',encoding='utf8'):
        r=json.loads(l);b,g=(r['B'],r['A']) if r['bad_side']=='B' else (r['A'],r['B'])
        for k in r['ruled_out']:
            q=re.match(r'MP cost (\d+)',str(b['options'].get(k,'')))
            if q and n(b['state']['me']['mp'])<int(q[1])<=n(g['state']['me']['mp']): D[b['state']['me']['name'],k].append(n(b['state']['me']['mp']))
    return D
PR=pairs()
def one(a):
    d,mo=a;c=C.Counter()
    if mo!='t9': return c
    for l in open(f'runs/{d}/judgements.jsonl',encoding='utf8'):
        try:j=json.loads(l)
        except Exception: continue
        s=j.get('state');o=(j.get('criteria') or {}).get('action') or {};k=j.get('action')
        if not isinstance(s,dict) or not s.get('threats') or not k: continue
        me=s['me'];mp=n(me['mp']);t=s['threats'][0];w=me['name']
        c['all']+=1;c['wait offered']+='wait' in o;c['wait picked']+=k=='wait'
        for x,tx in o.items():
            q=x.startswith('special_') and re.match(r'MP cost (\d+)',str(tx))
            if not q or 'still works' in tx: continue
            ps=PR.get((w,x))
            if mp>=int(q[1]): c['ap',w,x,0]+=1;c['ap',w,x,1]+=k==x;continue
            if ps: g=min(abs(mp-v) for v in ps);b=next(v for v in(100,60,40,25,10,0) if g>=v);c['nr',w,x,b,0]+=1;c['nr',w,x,b,1]+=k==x
        if me['guard_state']=='broken': c['broken',k]+=1
        if w=='John':
            F=[f for f in s.get('own_objects') or [] if f['what']=='force field']
            for f in F:
                if f.get('line')=='on your line': c['fd',f['distance']//50*50]+=1
            A=[f for f in F if f.get('line')=='on your line' and f['side']==t['side'] and 30<=f['distance']<t['distance']]
            if A and mp>=75 and any(x in o for x in('special_energy_blast','special_energy_disk')):
                sh=k in('special_energy_blast','special_energy_disk');f=min(x['distance'] for x in A)
                for key in(('far',f>=100),('fields',min(2,len(A))),('row',t['line']!='on your line' and t.get('line_gap',0)>=20)): c['js',*key,0]+=1;c['js',*key,1]+=sh
    return c
if __name__=='__main__':
    with ProcessPoolExecutor(6) as ex:K=sum(ex.map(one,games().items(),chunksize=4),C.Counter())
    print({k:K[k] for k in('all','wait offered','wait picked')})
    print('broken',[(k[1],v) for k,v in K.most_common() if k[0]=='broken'][:8])
    like={(k[1],k[2]) for k in K if k[0]=='ap' and k[3]==0 and K[k]>=15 and K['ap',k[1],k[2],1]/K[k]>=.15};print('moves he likes (15%+ when he can pay)',len(like))
    for b in(0,10,25,40,60,100):
        a=sum(v for k,v in K.items() if k[0]=='nr' and k[3]==b and k[4]==0 and k[1:3] in like);p=sum(v for k,v in K.items() if k[0]=='nr' and k[3]==b and k[4]==1 and k[1:3] in like);print(' nearest pair',b,'+ MP away:',p,'/',a,f'{100*p/max(a,1):.2f}%',[(k[2][8:],v) for k,v in K.most_common() if k[0]=='nr' and k[3]==b and k[4]==1 and k[1:3] in like][:4])
    print('field distance, all questions',sorted((k[1],v) for k,v in K.items() if k[0]=='fd'));print('shots into it',{k[1:3]:(K[(*k[:3],1)],K[(*k[:3],0)]) for k in K if k[0]=='js'})
