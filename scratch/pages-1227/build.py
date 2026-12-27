# build.py: writes gaps.html, the page on which habits come from which training pairs, how many pairs a lesson took, and the 24 pairs on John's own field.
import json,collections as C
src=open('scratch/pages-1226/offcam/offcam.html',encoding='utf8').read();css=src[src.index('<style>')+7:src.index('</style>')]
n=lambda s:int(str(s).split()[0])
def bar(rows,mx=100,unit='%'):
    return '<div class="h">'+''.join(f'<span>{a}</span><div><i class="{c}" style="width:{max(1,round(70*v/mx))}%"></i>{t}</div>' for a,v,t,c in rows)+'</div>'
def table(head,rows): return '<div class="tw"><table><tr>'+''.join(f'<th>{h}</th>' for h in head)+'</tr>'+''.join('<tr>'+''.join(f'<td>{c}</td>' for c in r)+'</tr>' for r in rows)+'</table></div>'
S=json.load(open('scratch/gaps-1227/sweep-t9.json'));N,V=S['special_heal_self|no option of 100 MP or less']
D=[json.loads(l) for l in open('scratch/audit-1226/draft/flips-train-all.jsonl',encoding='utf8')];T9=[json.loads(l) for l in open('training/data-t9/flips-train-all.jsonl',encoding='utf8')]
bg=lambda r:(r['B'],r['A']) if r['bad_side']=='B' else (r['A'],r['B'])
def mps(R): return [(n(bg(r)[0]['state']['me']['mp']),n(bg(r)[1]['state']['me']['mp'])) for r in R if r['family']=='mp_unaffordable_special' and 'special_heal_self' in r['ruled_out']]
def heal():
    X=lambda m:44+m*640/500;Y=lambda p:210-p*1.8
    o='<svg viewBox="0 0 700 330" role="img" aria-label="How often he picks the heal at each MP, with the training pairs below">'
    for p in(0,50,100): o+=f'<line x1="44" x2="684" y1="{Y(p)}" y2="{Y(p)}" stroke="#b9c6dc"/><text x="38" y="{Y(p)+5}" text-anchor="end">{p}%</text>'
    o+=f'<line x1="{X(350)}" x2="{X(350)}" y1="14" y2="300" stroke="#13203f" stroke-dasharray="5 4"/><text x="{X(350)-6}" y="26" text-anchor="end">costs 350</text>'
    o+='<polyline fill="none" stroke="#1c4db8" stroke-width="3" points="'+' '.join(f'{X(m):.0f},{Y(100*a/N):.0f}' for m,a,_ in V)+'"/>'+''.join(f'<circle cx="{X(m):.0f}" cy="{Y(100*a/N):.0f}" r="4" fill="#1c4db8"/>' for m,a,_ in V)
    for y,lab,R in((246,'Last training',T9),(296,'Draft now',D)):
        o+=f'<text x="44" y="{y-10}">{lab}</text>'
        for b,g in mps(R): o+=f'<circle cx="{X(b):.0f}" cy="{y+4}" r="6" fill="#bd2f1c" fill-opacity=".45"/><circle cx="{X(g):.0f}" cy="{y+4}" r="6" fill="#1c7445" fill-opacity=".45"/>'
    return o+''.join(f'<text x="{X(m)}" y="326" text-anchor="middle">{m}</text>' for m in(0,100,200,300,400,500))+'</svg>'
# the 24 pairs
KEEP=[];OUT=[]
for r in D:
    if r['family']!='own_field_shot': continue
    t=r['boards']['B']['tick']
    j=next(j for j in map(json.loads,filter(None,open(f"runs/{r['run']}/judgements.jsonl",encoding='utf8').read().split('\n'))) if j.get('tick')==t)
    me,f=j['arena']['me'],j['arena']['threats'][0];d=1 if f['x']>me['x'] else -1
    F=[(round((e['x']-me['x'])*d),round(e['z']-me['z'])) for e in j['arena']['ownEnergy'] if e.get('id')==200 and 60<=e['frame']<=69]
    x,z=round((f['x']-me['x'])*d),round(f['z']-me['z']);ahead=min(a for a,_ in F if a>0)
    why='' if abs(z)<=17 and x-ahead>10 else f'{f["name"]} stands {abs(z)} off his row' if abs(z)>17 else f'{f["name"]} stands right at the field'
    (OUT if why else KEEP).append((r['run'],t,f['name'],x,z,F,me['mp'],why))
assert len(KEEP)+len(OUT)==24
def card(c,i):
    run,t,who,x,z,F,mp,why=c;s=250/max(x,120);X=lambda a:52+a*s;Y=lambda q:46+q*.55
    g=f'<svg viewBox="0 0 330 92" role="img" aria-label="John, his field and {who} seen from above"><rect width="330" height="92" fill="#cfe0f3"/><rect y="{Y(0)-8}" width="330" height="16" fill="#e9f1fb"/>'
    for a,q in F: g+=f'<rect x="{X(a)-3:.0f}" y="{Y(q)-13:.0f}" width="6" height="26" rx="3" fill="#f0b400"/>'
    g+=f'<circle cx="{X(0)}" cy="{Y(0)}" r="9" fill="#1c4db8"/><circle cx="{X(x):.0f}" cy="{Y(z):.0f}" r="9" fill="#bd2f1c"/></svg>'
    return f'<div class="c"><b>{i}. {who}</b> {x} away, {mp} MP{g}<small>{why or "Keep"}. Game {run[5:10]} {run[11:19].replace("-",":")}, tick {t} ({t/30:.0f} s)</small></div>'
cards=lambda L,k:'<div class="cs">'+''.join(card(c,i+k) for i,c in enumerate(L))+'</div>'
P=lambda *x:''.join(f'<p>{a}</p>' for a in x)
H=f'''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>His mistakes, traced to his training pairs</title><style>{css}
.panel{{position:static;min-height:0;box-shadow:none}}.tw{{overflow-x:auto;margin:12px 0}}table{{border-collapse:collapse;width:100%;font-size:16px}}th,td{{text-align:left;padding:8px 10px 8px 0;border-bottom:1px solid #b9c6dc;vertical-align:top}}svg{{display:block;width:100%;height:auto;margin:8px 0}}svg text{{font:600 14px "Segoe UI",Roboto,sans-serif;fill:#13203f}}
.cs{{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:16px}}small{{color:var(--soft);font-size:14px}}.dot{{display:inline-block;width:12px;height:12px;border-radius:50%;margin-right:5px}}</style></head><body><main>
<section class="top"><h1>His mistakes, traced to his training pairs</h1>
{P("A pair shows him two almost equal moments: a move works in one and fails in the other. I compared every pair lesson with the 180 games of the current model (since December 19) and 45 games of the December 12 model.","<b>The number of pairs is rarely the problem. Where they sit is.</b> He avoids what the pairs show, and keeps making the mistake just outside it.","Counts here are questions, not separate tries. He is asked every few ticks, so one mistake can count several times.")}</section>
<section class="panel"><h2>What went wrong, by cause</h2>
<h3>The pairs cover only a thin slice</h3>
{table(["Mistake","How often","What the last training showed"],[["Heals without the 350 MP","317 of 7,175 (4%)","Mostly 275 to 325 MP. He does it at 50 to 99."],["Icicle without the 150 MP","192 of 2,863 (7%)","11 price pairs, against 175 that push the icicle up"],["Explosion without the 300 MP","219 of 3,200 (7%)","11 price pairs, none below 100 MP"],["Runs away with 20 to 120 left behind him","366 of 4,325 (8%)","Only under 20 left. There he does it in 2.5%."]])}
<h3>No pair teaches it</h3>
{table(["Mistake","How often","In the draft now?"],[["Blocks an enemy on the floor, nothing coming","1,890 of 5,416 (35%)","Only when our own shot is up: 434 of the 1,890"],["Attacks or runs away with the enemy off camera","3,139 of 4,721 (66%)","Yes, 61 pairs, nearly all at 380 to 520 away"],["Louis transforms at 150 HP or more","177 of 1,536 (12%)","Yes, 57 pairs, but 51 sit at 150 to 199 HP. 153 of the 177 were at 300 or more."],["Run or dash attack from 300 or more","410 of 8,986 (5%)","No. He does it as often from there as from 100 to 200."]])}
<h3>The pairs pushed the habit up</h3>
{table(["Habit","How often","Why"],[["Dashes at a calm enemy 120 or more away when landing","144 of 149 (97%)","36 pairs said the dash works on a calm enemy. The December 12 model: 0 of 82. Those pairs are out."],["Shoots from 20 to 40 away","226 of 1,541 (15%)","Likely, not proven: 280 pairs say a shot misses at 0 to 9, and show it working at 20 to 39. The December 12 model: 5%."]])}
<h3>Too few pairs</h3>
{table(["Mistake","How often","Pairs"],[["Flips up beside the stage edge","64 of 87 (74%), same as mid-stage","8, now 10"],["Heals at full HP","Failed both checking pairs","5, still 5"]])}
<h3>Learned well</h3>
{table(["Lesson","Mistakes in games","Pairs"],[["No block with a broken guard","0 of 1,182","145"],["No block against a run attack","0 of 153","55"],["No shot into an enemy John's field","0 of 61","82"],["No walking into that field","0 of 85","39"],["No weak punch at a falling enemy","3 of 700","14"],["No punch from 120 or more","157 of 13,948 (1%)","84 of the 195 reach pairs"]])}</section>
<section class="panel"><h2>John's heal, one fact changed</h2>
{P(f"I gave the current model the same {N} saved questions and changed only his MP. Moves of 100 MP or less were off the menu, so a cheap move couldn't hide the heal.")}{heal()}
<p><span class="dot" style="background:#bd2f1c"></span>pair says no <span class="dot" style="background:#1c7445;margin-left:14px"></span>pair says yes</p>
{P("He says no where the pairs said no: at 45 MP and below, and at 325. In between he guesses.","He also learned &quot;heal at about 376&quot; instead of &quot;heal from 350 up&quot;: 39 of 40 at 360 MP, but 14 of 40 at 500.","<b>The draft doesn't fix this yet, and I told you it did.</b> It has no heal pair between 50 and 175 MP, where 176 of the 317 mistakes sit between 75 and 99.")}</section>
<section class="panel"><h2>How many pairs a lesson took</h2>
{P("Both training runs tested him on checking pairs every 40 steps. That shows how often a lesson had been shown before he passed 90% of them for good. I only count lessons with at least 4 checking pairs.")}
{bar([("Something new appears: a force field, a broken guard, a stronger ball",25,"mostly 10 to 80 showings",""),("Compare two numbers: distance, HP, room",60,"55 to 200 showings","r"),("MP against price, 30 moves together",100,"136 and 405 showings","r")])}
{P("The next training shows each pair about twice. So, as a rule of thumb:")}
{table(["Kind of lesson","Pairs to aim for","Placement"],[["Something new appears","15 to 40","Different games and distances"],["Compare two numbers","50 to 100","Spread over the whole range, on both sides"],["One more move in a lesson he already has","10 to 15","At the values where he makes the mistake"],["Any lesson","4 or more checking pairs","Otherwise the pass rate means nothing"]])}
{P("Two lessons of the first kind never got there: not punching at a stronger ball (13 pairs) and not shooting into Freeze's ice ball (9 and 25 pairs).","These are estimates from two runs, not a law. The same 11 or so price pairs per move gave anything from 0% to 7% mistakes, so a count alone never settles it.")}</section>
<section class="panel"><h2>The 24 pairs on John's own field</h2>
{P("Seen from above: blue is John, yellow his field, red the enemy. The light strip is John's row. Each pair shows this moment with and without the field, and lowers his energy blast and energy disk only when the field is there.",f"<b>I'd keep {len(KEEP)} and drop {len(OUT)}.</b> When the enemy is well off his row, John steps over to him before shooting, and the shot can then pass beside the field. So &quot;the field stops it&quot; isn't proven there.")}
<h3>Keep ({len(KEEP)})</h3>{cards(KEEP,1)}<h3>Drop ({len(OUT)})</h3>{cards(OUT,len(KEEP)+1)}</section>
<section class="panel"><h2>We have seen this before</h2>
{table(["When","What the pairs did","What he did"],[["Dec 5","88 pairs pushed flipping up down","Stayed down in 99% of falls"],["Dec 12","756 pairs pushed block up","Block went from 0% to 45% of picks"],["Dec 12","The flute was shown as good at about 375 MP","Henry played it the moment he had 350"],["Dec 15","Ice blast and fire ball were left out of the price pairs","Ice blast without MP: 16%. After 11 pairs: 2%."],["Dec 25","The off-screen line sat mostly where running away worked","Ran away 29% with the line, 8% without"],["Dec 19","36 landing pairs, seen 1 tick before landing","Dashes at the enemy on nearly every landing"]])}</section></main></body></html>'''
open('scratch/pages-1227/gaps.html','w',encoding='utf8').write(H);print(len(H),len(KEEP),len(OUT),[c[-1] for c in OUT])
