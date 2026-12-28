"""clipfacts.py: for every clip of pages-1223/behaviour-problems.html, the question he answered there: what he was told and picked. Writes clipfacts.json."""
import json,glob,re
b=open('scratch/pages-1228/tmp/bp.txt',encoding='utf8').read()
C=re.findall(r'data-id="([^"]+)".*?<b>([\d.]+)</b>(.*?)<br>',b,flags=re.S);M={'f-leap-a':dict(run='2026-12-23T00-57-24',a=558,b=580),'f-leap-b':dict(run='2026-12-23T01-50-31',a=534,b=545)}
for f in sorted(glob.glob('scratch/pages-1223/*.json')):
    d=json.load(open(f,encoding='utf8'))
    for m in (d if isinstance(d,list) else []):
        if isinstance(m,dict) and m.get('id') and 'run' in m: M.setdefault(m['id'],m)
out={}
for i,no,cap in C:
    m=M[i];J=[]
    for l in open(f"runs/{m['run']}/judgements.jsonl",encoding='utf8'):
        j=json.loads(l)
        if m['a']-9<=j['tick']<=m['b']+3 and isinstance(j.get('state'),dict) and j['state'].get('threats'): J.append(j)
    q=[(j['tick'],j.get('action'),j['state']['threats'][0]['doing'],j['state']['threats'][0]['distance'],j['state']['threats'][0].get('on_screen'),j['state']['me']['stance'],[x['what'] for x in j['state'].get('danger') or []],j['state']['me']['mp'],j['state']['me']['hp'],j['state']['me'].get('room_behind'),bool(j['state'].get('own_projectiles'))) for j in J]
    out[no]=dict(id=i,run=m['run'],a=m['a'],b=m['b'],q=q)
    print(no,m['a'],' || '.join(f"{t} {k} |{d} {x}{' OFF' if o is False else ''}{' D' if D else ''}{' own' if w else ''} r{r}" for t,k,d,x,o,s,D,mp,hp,r,w in q[:5])[:330])
json.dump(out,open('scratch/behaviour-1228/clipfacts.json','w'))
