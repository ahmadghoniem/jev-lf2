# howmany.py: from the training logs, how many showings each lesson had when its checking pairs were first passed for good (90% and never under 85% after).
import json,collections as C
WORD={'lying_filter_off','icicle_on_frozen','invisible_filter_off','our_guard_broken','falling_enemy_late','normal_ball_into_reflecting_strike','ice_into_strong_ball','unblockable_incoming','field_returns_normal_ball','field_blocks_shot','field_punishes_walk_in','normal_ball_into_fire_run','our_piercing_vs_breaker','incoming_piercing_vs_our_normal','shot_into_fire_run','ball_into_ice_column','juggle_weak_hit','reflect_strike_vs_strong_ball','reflect_special_vs_strong_ball','landing_dash_into_hit','thrown_fall','ice_ball_converts_ours'}
L=[json.loads(l) for l in open('training/train/models/t9-step360-bf16/log.jsonl',encoding='utf8')]
runs=[];cur=None
for r in L:
    if r['event']=='start': cur=[];runs.append(cur)
    if cur is not None: cur.append(r)
out=[]
for run,d in zip(runs,('t8','t9')):
    N=C.Counter(json.loads(l)['family'] for l in open(f'training/data-{d}/flips-train-all.jsonl',encoding='utf8'));tot=sum(N.values());E={};step=0
    for r in run:
        if r['event']=='scenarios': step=r.get('step',step)
        if r['event']=='eval_flips' and not(step==0 and E.get(0) is None and E): E[step]=r
    if d=='t8': E={k:v for k,v in E.items()}
    for f in N:
        S=[(s,E[s][f]['joint_pass']) for s in sorted(E) if s and f in E[s]]
        if not S: continue
        n=E[max(E)][f]['n'];ok=next((s for i,(s,p) in enumerate(S) if p>=.9 and all(q>=.85 for _,q in S[i:])),None)
        out.append((f in WORD,d,f,N[f],n,ok,ok and round(ok*16/tot*N[f]),S[-1][1],round(360*16/tot*N[f])))
for w in(True,False):
    print('WORD' if w else 'NUMBER')
    for r in sorted(r for r in out if r[0]==w): print('  ',*r[1:3],'pairs',r[3],'checking',r[4],'| learnt at step',r[5],'after showings',r[6],'| end',r[7],'of',r[8],'showings')
