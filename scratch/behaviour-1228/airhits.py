"""airhits.py: jump attacks and leap attacks that really came out, by fighter: did the enemy lose HP within 20 ticks of the strike, and what he was doing at the pick (all t9 games)."""
import json,sys,collections as C
sys.path.insert(0,'scratch/gaps-1227')
from price import games
from concurrent.futures import ProcessPoolExecutor
import glob,os
FR={}
for f in glob.glob('build/*.json'):
    try: F=json.load(open(f,encoding='utf8'))
    except Exception: continue
    fr=F.get('frames') if isinstance(F,dict) else None
    if fr: FR[os.path.basename(f)[:-5].capitalize()]={int(i):x.get('name') for i,x in (fr.items() if isinstance(fr,dict) else enumerate(fr)) if x}
LEAP={'jumphit','leap_attack','rower_jump','jump_sword'}
def one(a):
    d,mo=a;o=[]
    if mo not in('t9','step160'): return o
    T=[q for q in (json.loads(l) for l in open(f'runs/{d}/ticks.jsonl',encoding='utf8')) if q.get('me') and q.get('threats')];at={q['tick']:q for q in T}
    try: who=json.load(open(f'runs/{d}/manifest.json',encoding='utf8')).get('character')
    except Exception: who='?'
    prev=None
    for q in T:
        t=q['tick'];k=q.get('action')
        new=k in('jump_attack','special_leap_attack','then_leap_attack','dash_attack','run_attack','special_turning_kick') and q.get('source')=='student' and prev!=k;prev=k
        if not new: continue
        w=[at[t+u] for u in range(1,31) if t+u in at];e=q['threats'][0]
        nm={(FR.get(who) or {}).get(x['me'].get('frame')) for x in w[:26]};want={'jump_attack':'jump_attack','special_leap_attack':'jumphit','then_leap_attack':'jumphit','dash_attack':'dash_attack','run_attack':'run_attack','special_turning_kick':None}[k]
        if want and want not in nm and not (k.endswith('leap_attack') and any((n or '') in LEAP for n in nm)): continue
        if k=='then_leap_attack': k='special_leap_attack'
        ground=q['me']['doing'] in('neutral','walking','running','blocking','recovering','standing')
        hit=e['hp']-min([x['threats'][0]['hp'] for x in w] or [e['hp']]);lost=q['me']['hp']-min([x['me']['hp'] for x in w] or [q['me']['hp']])
        kind='falling' if e['doing']=='falling' else 'lying' if e['doing']=='knocked_down' else 'in the air' if e['doing'] in('in_the_air','jumping','flipping','dashing') else 'on his feet'
        o.append((k,who,kind,ground,hit,lost,d,t))
    return o
if __name__=='__main__':
    with ProcessPoolExecutor(6) as ex:R=[r for x in ex.map(one,games().items(),chunksize=4) for r in x]
    json.dump(R,open('scratch/behaviour-1228/airhits.json','w'))
    for ix in(1,2):
        if ix==1: print('ENEMY ON HIS FEET OR IN THE AIR'); R0=R; R=[r for r in R if r[2] in('on his feet','in the air')]
        else: R=R0
        for k in('jump_attack','special_leap_attack','dash_attack','run_attack','special_turning_kick'):
            print('\n',k)
            for w,c in C.Counter(r[ix] for r in R if r[0]==k).most_common():
                v=[r for r in R if r[0]==k and r[ix]==w];print(f'   {w:12} {c:4} enemy hurt {sum(r[4]>=8 for r in v):3} ({100*sum(r[4]>=8 for r in v)//c}%)  dealt {sum(r[4] for r in v)/c:5.1f} lost {sum(r[5] for r in v)/c:5.1f}')
