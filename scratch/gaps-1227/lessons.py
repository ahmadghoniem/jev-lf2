# lessons.py: every pair lesson against play. For each: asks in the games of t9 (since 12-19) and of step 160 where its situation came up and its move was on the
# menu, how often the ruled-out move was picked there, and how often the same move was picked outside the situation.
import json,re,sys,collections as C
sys.path.insert(0,'scratch/gaps-1227')
from price import games
from concurrent.futures import ProcessPoolExecutor
n=lambda s:int(str(s).split()[0])
BALL={'special_energy_ball','special_energy_blast','special_fire_ball','special_ice_blast','special_sword_wave','special_chasing_ball','special_energy_disk'}
SHOT=BALL|{'shoot','special_five_arrows','special_five_ninja_stars','special_super_arrow','special_dragon_palm'}
STRIKE={'rushes forward 230, kicking','rushes forward 190, kicking','kicks where it stands','leaps forward 260, striking','rushes forward 100, punching','rushes forward 350, kicking'}
STRONG={'a piercing ball','a piercing ball that chases','a ball-breaker'}
MELEE={'punch','jump_attack'}
ATT=SHOT|{'punch','jump_attack','run_attack','dash_attack','super_punch'}
def front(s,what):
    t=s['threats'][0]
    return [x for x in s.get('danger') or [] if x.get('what') in what and x.get('line')=='on your line' and x.get('side')=='front']
def ownfield(s):
    t=s['threats'][0]
    return [x for x in s.get('own_objects') or [] if x['what']=='force field' and x.get('line')=='on your line' and x.get('side')==t['side'] and 30<=x['distance']<t['distance']]
T=lambda s:s['threats'][0]
live=lambda s:T(s)['doing'] not in('knocked_down','falling')
# lesson: (moves, situation, the situation the comparison is taken from)
L={
 'ball_overlap_miss':(SHOT,lambda s:T(s)['distance']<10 and live(s),lambda s:20<=T(s)['distance']<60 and live(s)),
 'shot at 10-60 (not covered)':(SHOT,lambda s:10<=T(s)['distance']<=60 and live(s),lambda s:T(s)['distance']>120 and live(s)),
 'melee_out_of_reach: punch, 120+':({'punch'},lambda s:T(s)['distance']>=120 and live(s),lambda s:T(s)['distance']<70 and live(s)),
 'melee_out_of_reach: jump attack, 200+':({'jump_attack'},lambda s:T(s)['distance']>=200 and live(s),lambda s:T(s)['distance']<100 and live(s)),
 'run/dash attack at 300+ (no lesson)':({'run_attack','dash_attack'},lambda s:T(s)['distance']>=300 and live(s),lambda s:100<=T(s)['distance']<200 and live(s)),
 'icicle_on_frozen':({'special_icicle'},lambda s:T(s)['doing']=='frozen' and n(s['me']['mp'])>=150,lambda s:live(s) and T(s)['doing']!='frozen' and n(s['me']['mp'])>=150 and T(s)['distance']<220),
 'invisible_filter_off':(ATT,lambda s:T(s).get('invisible_ticks'),lambda s:live(s) and not T(s).get('invisible_ticks') and T(s)['name']=='Rudolf'),
 'our_guard_broken':({'defend'},lambda s:s['me']['guard_state']=='broken',lambda s:s['me']['guard_state']=='none' and T(s)['doing'] in('attacking','winding_up_attack')),
 'unblockable_incoming':({'defend'},lambda s:T(s).get('move')=='run attack' and T(s)['distance']<120,lambda s:T(s).get('move')=='punch' and T(s)['distance']<120),
 'normal_ball_into_reflecting_strike':(BALL,lambda s:T(s).get('move') in STRIKE and T(s)['line']=='on your line',lambda s:live(s) and not T(s).get('move') and T(s)['line']=='on your line'),
 'fire run: any normal shot':(BALL|{'shoot'},lambda s:T(s).get('move')=='charges forward on fire',lambda s:live(s) and T(s)['name']=='Firen' and T(s).get('move')!='charges forward on fire'),
 'field in the way: shots':(SHOT,lambda s:any(x['distance']<T(s)['distance'] for x in front(s,{'force field'})),lambda s:live(s) and T(s)['name']=='John' and not any(x['what']=='force field' for x in s.get('danger') or [])),
 'field_punishes_walk_in':({'close_in','run_in','close_distance'},lambda s:any(x['distance']<T(s)['distance'] for x in front(s,{'force field'})),lambda s:live(s) and T(s)['name']=='John' and not any(x['what']=='force field' for x in s.get('danger') or [])),
 'ice column in the way: shots':(BALL,lambda s:any(x['distance']<T(s)['distance'] for x in front(s,{'ice column'})),lambda s:live(s) and T(s)['name']=='Freeze' and not any(x['what']=='ice column' for x in s.get('danger') or [])),
 'strong ball coming: own normal ball':(BALL,lambda s:bool(front(s,STRONG)),lambda s:bool(front(s,{'a normal ball'}))),
 'strong ball coming: punch':({'punch'},lambda s:bool(front(s,STRONG)),lambda s:bool(front(s,{'a normal ball'}))),
 'run_out_at_edge: under 20':({'run_out'},lambda s:s['me']['room_behind']<20,lambda s:s['me']['room_behind']>=400),
 'run out with 20-120 left (not covered)':({'run_out'},lambda s:20<=s['me']['room_behind']<120,lambda s:s['me']['room_behind']>=400),
 'landing_dash_edge: under 60':({'land_dash_away'},lambda s:s['me']['room_behind']<60,lambda s:s['me']['room_behind']>=300),
 'landing: dash at a calm enemy 120+':({'land_dash_toward'},lambda s:T(s)['distance']>=120 and T(s)['doing'] in('walking','standing','running','blocking'),lambda s:T(s)['doing'] in('attacking','winding_up_attack','shooting')),
 'flip_up_edge':({'flip_up'},lambda s:s['me']['room_behind']<40,lambda s:s['me']['room_behind']>=200),
 'thrown_fall':({'stay_down'},lambda s:s['me'].get('thrown'),lambda s:not s['me'].get('thrown') and s['me']['room_behind']>=200),
 'juggle_weak_hit: punch':({'punch'},lambda s:T(s)['doing']=='falling' and T(s)['distance']<80,lambda s:T(s)['doing']=='standing' and T(s)['distance']<80),
 'explosion_low_hp':({'special_explosion'},lambda s:n(s['me']['hp'])<=40 and n(s['me']['mp'])>=300,lambda s:n(s['me']['hp'])>45 and n(s['me']['mp'])>=300),
 'explosion from out of reach (no lesson)':({'special_explosion'},lambda s:T(s)['distance']>93 and n(s['me']['mp'])>=300,lambda s:T(s)['distance']<=93 and n(s['me']['mp'])>=300),
 'louis_transform above 150 HP (left out)':({'special_transform'},lambda s:s['me']['name']=='Louis' and n(s['me']['hp'])>=150,lambda s:s['me']['name']=='Louis' and n(s['me']['hp'])<150),
 'hold_fifth_punch':({'punch_held'},lambda s:(s['me'].get('punches_this_hold') or 0)>=4,lambda s:(s['me'].get('punches_this_hold') or 0)<4 and s['me']['holding']!='none'),
 'own_field_shot (none)':({'special_energy_blast','special_energy_disk'},lambda s:s['me']['name']=='John' and n(s['me']['mp'])>=75 and bool(ownfield(s)),lambda s:s['me']['name']=='John' and n(s['me']['mp'])>=75 and not ownfield(s) and live(s)),
 'own_ball: block (none)':({'defend'},lambda s:bool(s.get('own_projectiles')) and not s.get('danger') and T(s)['doing'] not in('attacking','winding_up_attack','shooting'),lambda s:not s.get('own_projectiles') and not s.get('danger') and T(s)['doing'] not in('attacking','winding_up_attack','shooting')),
 'offscreen: attack or run out (none)':(ATT|{'run_out'},lambda s:T(s).get('on_screen') is False,lambda s:'on_screen' not in T(s) and T(s)['distance']>=380),
 'enemy down: block (no lesson)':({'defend'},lambda s:T(s)['doing']=='knocked_down' and not s.get('danger'),lambda s:T(s)['doing'] in('attacking','winding_up_attack')),
 'jump attack at a falling enemy (parked)':({'jump_attack'},lambda s:T(s)['doing']=='falling',lambda s:T(s)['doing']=='standing' and T(s)['distance']<100),
 'heal_full_hp':({'special_heal_self'},lambda s:n(s['me']['mp'])>=350 and n(s['me']['hp'])>=int(s['me']['hp'].split()[-1])-8,lambda s:n(s['me']['mp'])>=350 and n(s['me']['hp'])<int(s['me']['hp'].split()[-1])-60),
}
def one(a):
    d,mo=a;c=C.Counter()
    for l in open(f'runs/{d}/judgements.jsonl',encoding='utf8'):
        try:j=json.loads(l)
        except Exception: continue
        s=j.get('state');o=(j.get('criteria') or {}).get('action') or {};k=j.get('action')
        if not isinstance(s,dict) or len(s.get('threats') or [])<1 or not k: continue
        for name,(mv,bad,good) in L.items():
            off=[x for x in mv if x in o]
            if name=='offscreen: attack or run out (none)': off+=[x for x in o if x.startswith('special_') and 'Heals' not in str(o[x])]
            # only what he can pay for
            off=[x for x in off if not (q:=re.match(r'MP cost (\d+)',str(o[x]))) or int(q[1])<=n(s['me']['mp'])]
            if not off: continue
            try: w='bad' if bad(s) else 'good' if good(s) else None
            except (KeyError,TypeError): w=None
            if w: c[mo,name,w,'asks']+=1;c[mo,name,w,'picks']+=k in off;c[mo,name,w,'g',d]=1
    return c
if __name__=='__main__':
    G=games()
    with ProcessPoolExecutor(6) as ex:K=sum(ex.map(one,G.items(),chunksize=4),C.Counter())
    out={}
    for name in L:
        r=[]
        for mo in('t9','step160'):
            for w in('bad','good'):
                a,p=K[mo,name,w,'asks'],K[mo,name,w,'picks'];g=sum(1 for k in K if len(k)==5 and k[:3]==(mo,name,w));r.append((p,a,g))
        out[name]=r;f=lambda x:f'{x[0]}/{x[1]} ({100*x[0]/max(x[1],1):.1f}%, {x[2]} games)'
        print(f'{name}: t9 wrong {f(r[0])} | elsewhere {f(r[1])} || step160 wrong {f(r[2])} | elsewhere {f(r[3])}')
    json.dump(out,open('scratch/gaps-1227/lessons.json','w'))
