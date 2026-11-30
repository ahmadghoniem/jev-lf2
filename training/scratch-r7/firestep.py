"""Fire-step episodes in every logged run: ticks the fire_step reflex held the keys, what our fighter was doing when it
started, its depth before and after, and ticks until it was burning (frames 203-206) within 30 ticks (2026-11-27).
  python -I neon-plan/scratch-r7/firestep.py
"""
import json,glob,sys
# For each run: episodes of ticks where the fire_step reflex held the keys; did the fighter end up burning (frame 203-206) or
# still in fire within 30 ticks; how far did z move.
tot=0
for p in sorted(glob.glob('C:/LF2-Remastered/jev-harness/runs/*/ticks.jsonl')):
    rows=[]
    with open(p,encoding='utf8') as f:
        for line in f:
            if '"fire_step"' in line or rows:
                try: rows.append(json.loads(line))
                except: pass
    if not rows: continue
    ticks={r['tick']:r for r in rows if 'tick' in r}
    fs=[r['tick'] for r in rows if 'fire_step' in json.dumps(r.get('reflex') or r.get('source') or '') or '"fire_step"' in json.dumps(r)]
    eps=[];
    for t in fs:
        if eps and t-eps[-1][-1]<=3: eps[-1].append(t)
        else: eps.append([t])
    for e in eps:
        a=ticks[e[0]]; z0=a['me']['z']
        after=[ticks[t] for t in range(e[0],e[0]+31) if t in ticks]
        burn=next((r['tick']-e[0] for r in after if 203<=r['me']['frame']<=206),None)
        zend=ticks.get(e[-1],a)['me']['z']
        tot+=1
        print(p.replace(chr(92),'/').split('/')[-2], 'ticks',e[0],'-',e[-1],'n',len(e),'doing',a['me']['doing'],'z',z0,'->',zend,'burn_in',burn)
print('episodes',tot)
