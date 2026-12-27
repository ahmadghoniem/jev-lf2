"""dots.py <curves.json> <pairs.jsonl>: each priced move's confidence curve beside the MP values its pairs used ("no" and "yes" dots): size of the wrong bump, how far each wrong spot is from the nearest dot, the plateau above the price (12-28)."""
import json,sys,collections as C
cur=json.load(open(sys.argv[1]));R=[json.loads(l) for l in open(sys.argv[2],encoding='utf8') if l.strip()]
D=C.defaultdict(lambda:([],[]))
for r in R:
    if r['family']!='mp_unaffordable_special': continue
    bad=r['bad_side'];good='A' if bad=='B' else 'B';mp=lambda s:int(r[s]['state']['me']['mp'].split()[0])
    for k in r['ruled_out']: D[(r['A']['state']['me']['name'],k)][0].append(mp(bad));D[(r['A']['state']['me']['name'],k)][1].append(mp(good))
B=C.defaultdict(list);print(f"{'move':34}{'price':>5} dots  below:max@MP  mean below | above: mean min max | no-dots")
for key,res in sorted(cur.items(),key=lambda x:-max(p for v,p,h in x[1] if v<int(x[0].split('|')[2]))/max(1e-3,max(p for v,p,h in x[1]))):
    n,m,c=key.split('|');c=int(c);no,yes=D.get((n,m),([],[]));lo=[(p,v) for v,p,h in res if v<c-5];hi=[p for v,p,h in res if v>=c+10]
    if not lo or not hi: continue
    top=sum(hi)/len(hi);mx=max(lo);print(f"{n+' '+m[8:]:34}{c:5}{len(no):4}   {100*mx[0]:4.0f}% @{mx[1]:<4}{100*sum(p for p,v in lo)/len(lo):5.1f}% | {100*top:4.0f} {100*min(hi):3.0f} {100*max(hi):3.0f} | {sorted(no)}")
    for p,v in lo:
        if no: d=min(abs(v-x) for x in no);B[('has dots',0 if d<=12 else 1 if d<=25 else 2 if d<=50 else 3 if d<=100 else 4)].append(p/max(top,.02))
        else: B[('no dots',0)].append(p/max(top,.02))
    for v,p,h in res:
        if v>=c+10 and yes: d=min(abs(v-x) for x in yes);B[('above',0 if d<=12 else 1 if d<=25 else 2 if d<=50 else 3 if d<=100 else 4)].append(p/max(top,.02))
for k,v in sorted(B.items()): print(k[0],['<=12','13-25','26-50','51-100','>100'][k[1]],'MP from the nearest dot: confidence is',f"{100*sum(v)/len(v):.0f}% of the level above the price",len(v),'spots')
