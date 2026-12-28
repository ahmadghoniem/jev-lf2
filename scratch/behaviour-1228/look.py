"""look.py <run> <from> <to>: tick by tick what he picked, what he and the enemy did, plus every question asked in between (what it saw, when it was answered)."""
import json,sys
run,a,b=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]);last=None
for l in open(f'runs/{run}/judgements.jsonl',encoding='utf8'):
    j=json.loads(l)
    if a-8<=j['tick']<=b:
        s=j.get('state') or {};t=(s.get('threats') or [{}])[0];print('ASK',j['tick'],j.get('action'),'| he',s.get('me',{}).get('stance'),'| foe',t.get('name'),t.get('doing'),t.get('distance'),t.get('side'),t.get('lands_in_ticks'),'ms',j.get('latencyMs'),'| menu',len((j.get('criteria') or {}).get('action') or {}))
for l in open(f'runs/{run}/ticks.jsonl',encoding='utf8'):
    q=json.loads(l)
    if not q.get('me') or not a<=q['tick']<=b: continue
    t=q['threats'][0];k=(q.get('source'),q.get('action'),q['me']['doing'],q['me']['hp'],t['doing'],t['hp'])
    if k!=last: print(q['tick'],q.get('source'),q.get('action'),'| he',q['me'].get('frame'),q['me']['doing'],q['me']['hp'],'| foe',t.get('frame'),t['doing'],t['hp'],'dx',round(t['dx']),'y',round(t.get('y') or 0),q.get('key') or '');last=k
