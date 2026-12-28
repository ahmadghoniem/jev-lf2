"""airstrict.py: jump and leap attacks that came out in the t9 games, a hit counted only when the enemy loses 15+ HP on a tick the move itself is playing. Writes airstrict.json for the clips."""
import json,sys,os,glob,collections as C
sys.path.insert(0,'scratch/gaps-1227')
from price import games
from concurrent.futures import ProcessPoolExecutor
FR={}
for f in glob.glob('build/*.json'):
    try: F=json.load(open(f,encoding='utf8'))
    except Exception: continue
    fr=F.get('frames') if isinstance(F,dict) else None
    if fr: FR[os.path.basename(f)[:-5].capitalize()]={int(i):str(x.get('name')) for i,x in (fr.items() if isinstance(fr,dict) else enumerate(fr)) if x}
LEAP={'Davis':{'jumphit'},'John':{'jumphit'},'Deep':{'jump_sword','jump_sword1','jump_sword2'},'Rudolf':{'jump_sword'}}
def one(a):
    d,mo=a;o=[]
    if mo!='t9': return o
    M=json.load(open(f'runs/{d}/manifest.json',encoding='utf8'));who,vs=M.get('character'),M.get('vs');N=FR.get(who,{})
    T=[q for q in (json.loads(l) for l in open(f'runs/{d}/ticks.jsonl',encoding='utf8')) if q.get('me') and q.get('threats')]
    kind=lambda q:'jump attack' if N.get(q['me'].get('frame'))=='jump_attack' else 'leap attack' if N.get(q['me'].get('frame')) in LEAP.get(who,()) else None
    i=0
    while i<len(T):
        k=kind(T[i])
        if not k: i+=1;continue
        j=i;hit=0
        while j<len(T) and kind(T[j])==k:
            if j and T[j-1]['threats'][0]['hp']-T[j]['threats'][0]['hp']>=15: hit+=T[j-1]['threats'][0]['hp']-T[j]['threats'][0]['hp']
            j+=1
        if j<len(T) and T[j-1]['threats'][0]['hp']-T[j]['threats'][0]['hp']>=15: hit+=T[j-1]['threats'][0]['hp']-T[j]['threats'][0]['hp']
        f=T[i]['threats'][0];p=T[max(0,i-6)]['threats'][0]['doing'];e=T[min(len(T)-1,j+30)]
        o.append((k,who,vs,p,round(hit),round(T[i]['me']['hp']-min(q['me']['hp'] for q in T[i:j+31])),d,T[i]['tick'],T[j-1]['tick'],round(abs(f['dx'])),bool(M.get('video')),T[i].get('source')))
        i=j
    return o
if __name__=='__main__':
    with ProcessPoolExecutor(6) as ex:R=[r for x in ex.map(one,games().items(),chunksize=4) for r in x]
    json.dump(R,open('scratch/behaviour-1228/airstrict.json','w'))
    for k in('jump attack','leap attack'):
        v=[r for r in R if r[0]==k];print(f'\n{k}: {len(v)} came out, hit {sum(r[4]>0 for r in v)} ({100*sum(r[4]>0 for r in v)//len(v)}%), HP per try {sum(r[4] for r in v)/len(v):.1f}, lost within 1 s after {sum(r[5] for r in v)/len(v):.1f}')
        for w,c in C.Counter(r[1] for r in v).most_common():
            x=[r for r in v if r[1]==w];print(f'   {w:8}{c:4} hit {sum(r[4]>0 for r in x):3}  HP per try {sum(r[4] for r in x)/c:5.1f}  lost {sum(r[5] for r in x)/c:5.1f}')
        for w in('falling','knocked_down'): x=[r for r in v if r[3]==w];print('   enemy',w,len(x),'hit',sum(r[4]>0 for r in x))
        for good in(True,False):
            x=[r for r in v if (r[4]>0)==good and r[10] and r[6]>='2026-12-23'];x.sort(key=lambda r:(-r[4] if good else -r[5]));print('   good' if good else '   bad',[r[1:3]+r[3:10] for r in x[:14]])
