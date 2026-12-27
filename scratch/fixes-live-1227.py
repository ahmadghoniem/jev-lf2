# fixes-live-1227.py: the ten games of 12-26 (before) against the ten of 12-27 (after), same matchups, one count per harness fix of 12-26 evening and night. Judges the fixes, not how he plays.
import json,os,sys,collections as C
DR={7:set(range(255,262))|set(range(267,276)),9:set(range(280,288))};LEAD={255,256,267,268,269,280,281,282,283}
def rd(p):
    for l in open(p,encoding='utf8'):
        try: yield json.loads(l)
        except Exception: pass
for L in('t9-fixed-1226','t9-fixed-1227'):
    K=C.Counter();ex=[]
    for d in sorted(os.listdir('runs')):
        if d<'2026-12-26' or not os.path.exists(f'runs/{d}/manifest.json'): continue
        m=json.load(open(f'runs/{d}/manifest.json',encoding='utf8'))
        if m.get('label')!=L: continue
        K['games']+=1;K[m['loop'].get('outcome')]+=1;T=[t for t in rd(f'runs/{d}/ticks.jsonl') if t.get('me')];step=None;prev=None
        for i,t in enumerate(T):
            M=t['me'];r=t.get('source')=='reflex';act=t.get('action') if r else None;f=M['frame'];drain=f in DR.get(M['id'],())
            if drain and r and act=='defend' and prev!=act: K['3 automatic block inside a drain move'+(', first ticks' if f in LEAD else '')]+=1;ex.append((d,t['tick'],'block in drain',f))
            if drain and t.get('source')=='student' and f not in LEAD and t['action']!='carry_on' and not str(t['action']).startswith('then_stop'): K['4 ticks in a drain move with an old answer standing']+=1
            if r and act in('dodge_up','dodge_down') and act!=prev:
                if step and step[1]!=act and t['tick']-step[0]<=20: K['1 step back the other way within 20 ticks']+=1;ex.append((d,t['tick'],step[1],act))
                K['1 step spells']+=1
            if r and act in('dodge_up','dodge_down'): step=(t['tick'],act)
            if r and act!=prev and M['name']=='John' and i:
                p=T[i-1];Q=p['me'];S=[e for e in (p.get('energy') or [])+[x for x in p.get('items') or [] if x.get('inFlight') and not x.get('carried')] if e.get('hostile') and 'x' in e];F=[e for e in p.get('energy') or [] if e.get('id')==200 and 60<=e['frame']<=69 and (e.get('originalOwner')==Q['slot'] or e.get('group')==Q.get('team')) and abs(e['z']-Q['z'])<16]
                if S:
                    s=min(S,key=lambda e:abs(e['x']-Q['x']));cov=any((s['x']-Q['x'])*(e['x']-Q['x'])>0 and abs(e['x']-Q['x'])<abs(s['x']-Q['x']) and abs(s['z']-e['z'])<16 for e in F);K['2 John: automatic block or step for a shot'+(' his own field covers' if cov else ', no field in the way')]+=1
                    if cov: ex.append((d,t['tick'],'field covers',act,s.get('dataName')))
            prev=act
        for j in rd(f'runs/{d}/judgements.jsonl'):
            s=j.get('state');a=j.get('arena') or {}
            if not isinstance(s,dict) or not s.get('threats') or not a.get('threats'): continue
            if s['me']['name'].startswith('Louis') and a['me'].get('id') not in(6,): K['5 LouisEX reads '+str(s['me'].get('stance'))]+=1
            x=s['threats'][0];off=x.get('on_screen') is False;K['6 questions']+=1;K['6 marked off camera']+=off;c=a.get('camera') or {}
            if off and j.get('action'): K['6 run away, marked off']+=j['action']=='run_out'
            if off and not s.get('danger') and x['distance']<200: K['6 marked off but under 200 away']+=1
    print('==',L);[print('  ',k,v) for k,v in sorted(K.items(),key=lambda q:str(q[0]))];print(*ex[:14],sep='\n')
