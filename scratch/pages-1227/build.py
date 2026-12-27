# build.py: writes gaps.html (improved in place 12-27 evening after the owner's notes): why he makes a mistake, tested on five lessons; what each count means; own-field pairs; running away off camera;
# landings; pairs a game contradicts; checking pairs; blocking at an enemy on the floor. Data: scratch/gaps-1227/ (sweep-t9.json, sweep2.json, draft/), before = scratch/audit-1226/draft.
import json,base64,collections as C
src=open('scratch/pages-1226/offcam/offcam.html',encoding='utf8').read();css=src[src.index('<style>')+7:src.index('</style>')]
n=lambda s:int(str(s).split()[0]);J=lambda p:[json.loads(l) for l in open(p,encoding='utf8') if l.strip()]
def bar(rows,mx=100):
    return '<div class="h">'+''.join(f'<span>{a}</span><div><i class="{c}" style="width:{max(1,round(62*v/mx))}%"></i>{t}</div>' for a,v,t,c in rows)+'</div>'
def table(head,rows): return '<div class="tw"><table><tr>'+''.join(f'<th>{h}</th>' for h in head)+'</tr>'+''.join('<tr>'+''.join(f'<td>{c}</td>' for c in r)+'</tr>' for r in rows)+'</table></div>'
P=lambda *x:''.join(f'<p>{a}</p>' for a in x)
say=lambda x:f'<p class="mine">{x}</p>'
OLD,NEW='scratch/audit-1226/draft','scratch/gaps-1227/draft'
T9=J('training/data-t9/flips-train-all.jsonl');DO=J(OLD+'/flips-train-all.jsonl');DN=J(NEW+'/flips-train-all.jsonl')
OF=[r for r in DN if r['family']=='own_field_shot']
bg=lambda r:(r['B'],r['A']) if r['bad_side']=='B' else (r['A'],r['B'])
def vals(R,fam,move,key='mp'): return [tuple(n(b['state']['me'][key]) for b in bg(r)) for r in R if r['family']==fam and move in r['ruled_out']]
S1=json.load(open('scratch/gaps-1227/sweep-t9.json'));S2=json.load(open('scratch/gaps-1227/sweep2.json'))
def chart(V,N,rows,line,label,ticks,top,name,cost_right=False):
    X=lambda m:44+m*640/top;Y=lambda p:190-p*1.6;h=214+50*len(rows)
    o=f'<svg viewBox="0 0 700 {h+26}" role="img" aria-label="{name}">'
    for p in(0,50,100): o+=f'<line x1="44" x2="684" y1="{Y(p)}" y2="{Y(p)}" stroke="#b9c6dc"/><text x="38" y="{Y(p)+5}" text-anchor="end">{p}</text>'
    if line is not None: o+=f'<line x1="{X(line):.0f}" x2="{X(line):.0f}" y1="14" y2="{h}" stroke="#13203f" stroke-dasharray="5 4"/><text x="{X(line)+(6 if cost_right else -6):.0f}" y="24" text-anchor="{"start" if cost_right else "end"}">{label}</text>'
    o+='<polyline fill="none" stroke="#1c4db8" stroke-width="3" points="'+' '.join(f'{X(m):.0f},{Y(100*a/N):.0f}' for m,a,_ in V)+'"/>'+''.join(f'<circle cx="{X(m):.0f}" cy="{Y(100*a/N):.0f}" r="4" fill="#1c4db8"/>' for m,a,_ in V)
    for i,(lab,R) in enumerate(rows):
        y=226+50*i;o+=f'<text x="44" y="{y-6}">{lab}</text>'
        for b,g in R:
            if b is not None: o+=f'<circle cx="{X(min(b,top)):.0f}" cy="{y+7}" r="6" fill="#bd2f1c" fill-opacity=".45"/>'
            if g is not None: o+=f'<circle cx="{X(min(g,top)):.0f}" cy="{y+7}" r="6" fill="#1c7445" fill-opacity=".45"/>'
    return o+''.join(f'<text x="{X(m):.0f}" y="{h+20}" text-anchor="middle">{m}</text>' for m in ticks)+'</svg>'
KEY='<p><span class="dot" style="background:#bd2f1c"></span>a pair says no here <span class="dot" style="background:#1c7445;margin-left:14px"></span>a pair says yes here</p>'
MP=[0,100,200,300,400,500]
N,V=S1['special_heal_self|no option of 100 MP or less']
hm='special_heal_self';H9,HO,HN=vals(T9,'mp_unaffordable_special',hm),vals(DO,'mp_unaffordable_special',hm),vals(DN,'mp_unaffordable_special',hm)
heal=chart(V,N,[('Last training',H9)],350,'costs 350',MP,500,"How often he picks John's heal at each MP")
def s2(k,rows,*a,**w): N,V=S2[k];return chart(V,N,rows,*a,**w)
arrow=s2('super arrow by MP',[('Last training',vals(T9,'mp_unaffordable_special','special_super_arrow'))],200,'costs 200',MP,500,"Henry's super arrow at each MP")
exp=s2('explosion by MP',[('Last training',vals(T9,'mp_unaffordable_special','special_explosion'))],300,'costs 300',MP,500,"Firen's explosion at each MP")
hpv=[(b,min(g,200)) for b,g in vals(T9,'explosion_low_hp','special_explosion','hp')]
S2['hp200']=[S2['explosion by HP'][0],[v for v in S2['explosion by HP'][1] if v[0]<=250]]
exphp=s2('hp200',[('Last training',hpv)],40,'costs 40 HP',[0,40,100,150,200,250],250,"Firen's explosion at each HP",cost_right=True)
S2['room200']=[40,[v for v in S2['run away by room behind'][1] if v[0]<=200]]
wall=s2('room200',[('Last training',[(0,None)]*12)],None,'',[0,50,100,150,200],200,'Running away by room behind him')
def spread(old,new,line,top,ticks,name):
    X=lambda m:44+m*640/top;o=f'<svg viewBox="0 0 700 156" role="img" aria-label="{name}"><line x1="{X(line):.0f}" x2="{X(line):.0f}" y1="8" y2="130" stroke="#13203f" stroke-dasharray="5 4"/>'
    for y,lab,R in((40,f'Before ({len(old)} pairs)',old),(100,f'Now ({len(new)} pairs)',new)):
        o+=f'<text x="44" y="{y-14}">{lab}</text>'
        for b,g in R: o+=f'<circle cx="{X(b):.0f}" cy="{y+6}" r="7" fill="#bd2f1c" fill-opacity=".45"/><circle cx="{X(g):.0f}" cy="{y+6}" r="7" fill="#1c7445" fill-opacity=".45"/>'
    return o+''.join(f'<text x="{X(m):.0f}" y="150" text-anchor="middle">{m}</text>' for m in ticks)+'</svg>'
mv=lambda R,m:vals(R,'mp_unaffordable_special',m)
LO,LN=[(b,g) for b,g in vals(DO,'louis_armour_hp','special_transform','hp')],[(b,g) for b,g in vals(DN,'louis_armour_hp','special_transform','hp')]
# own field cards
OF.sort(key=lambda r:r['evidence']['enemy']);cards=''
for i,r in enumerate(OF,1):
    t=r['boards']['B']['tick'];j=next(j for j in J(f"runs/{r['run']}/judgements.jsonl") if j.get('tick')==t);me,f=j['arena']['me'],j['arena']['threats'][0];d=1 if f['x']>me['x'] else -1
    e=[e for e in j['arena']['ownEnergy'] if e.get('id')==200 and 60<=e['frame']<=69];assert len(e)==1
    x,z,a,q=round((f['x']-me['x'])*d),round(f['z']-me['z']),round((e[0]['x']-me['x'])*d),round(e[0]['z']-me['z']);X=lambda v:30+v*270/420;Y=lambda v:46+v*.55
    g=f'<svg viewBox="0 0 330 92" role="img" aria-label="John, his field and {f["name"]} seen from above"><rect width="330" height="92" fill="#cfe0f3"/><rect y="38" width="330" height="16" fill="#e9f1fb"/><rect x="{X(a)-3:.0f}" y="{Y(q)-13:.0f}" width="6" height="26" rx="3" fill="#f0b400"/><circle cx="{X(0):.0f}" cy="46" r="9" fill="#1c4db8"/><circle cx="{X(x):.0f}" cy="{Y(z):.0f}" r="9" fill="#bd2f1c"/></svg>'
    cards+=f'<div class="c"><b>{i}. {f["name"]}</b> {x} away, field {a} ahead, {round(me["mp"])} MP{g}<small>Game {r["run"][5:10]} {r["run"][11:19].replace("-",":")}, tick {t} ({t/30:.0f} s)</small></div>'
# the clip's positions
K=[(q['tick'],q['me']['x'],q['threats'][0]['x'],q['camera']['left'],q['camera']['right']) for q in J('runs/2026-12-23T02-02-02/ticks.jsonl') if q.get('me') and q.get('threats') and 40<=q['tick']<=165 and q['tick']%5==0]
X=lambda v:30+v*640/2100;Y=lambda t:24+(t-40)*2
trace='<svg viewBox="0 0 700 300" role="img" aria-label="John, Dennis and the camera over four seconds"><polygon fill="#fff" stroke="#8b98b5" points="'+' '.join(f'{X(k[3]):.0f},{Y(k[0])}' for k in K)+' '+' '.join(f'{X(k[4]):.0f},{Y(k[0])}' for k in reversed(K))+'"/>'
for i,c in((1,'#1c4db8'),(2,'#bd2f1c')): trace+=f'<polyline fill="none" stroke="{c}" stroke-width="5" points="'+' '.join(f'{X(k[i]):.0f},{Y(k[0])}' for k in K)+'"/>'
trace+=f'<text x="{X(K[0][1])-8:.0f}" y="18" text-anchor="end">John</text><text x="{X(K[0][2])+8:.0f}" y="18">Dennis</text><text x="{X(1130):.0f}" y="{Y(104)}" text-anchor="middle">on camera</text><text x="690" y="294" text-anchor="end">4 seconds later</text></svg>'
def stage(foe,arrow,txt,col):
    a=f'<path d="M{120 if arrow>0 else 96} 62h{60*arrow}m{-12*arrow} -8l{12*arrow} 8l{-12*arrow} 8" fill="none" stroke="{col}" stroke-width="5"/>' if arrow else ''
    return f'<div class="c"><svg viewBox="0 0 330 104" role="img" aria-label="{txt}"><rect width="330" height="104" fill="#b4c7de"/><rect x="24" y="12" width="190" height="80" fill="#fff" stroke="#13203f" stroke-width="3"/><circle cx="108" cy="62" r="11" fill="#1c4db8"/><circle cx="{foe}" cy="62" r="11" fill="#bd2f1c"/>{a}</svg><small>{txt}</small></div>'
clip=base64.b64encode(open('scratch/pages-1227/offcam-run.mp4','rb').read()).decode()
H=f'''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>His mistakes, traced to his training pairs</title><style>{css}
.panel{{position:static;min-height:0;box-shadow:none}}.tw{{overflow-x:auto;margin:12px 0}}table{{border-collapse:collapse;width:100%;font-size:16px}}th,td{{text-align:left;padding:8px 10px 8px 0;border-bottom:1px solid #b9c6dc;vertical-align:top}}svg{{display:block;width:100%;height:auto;margin:8px 0}}svg text{{font:600 14px "Segoe UI",Roboto,sans-serif;fill:#13203f}}
.cs{{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:16px}}small{{color:var(--soft);font-size:14px}}.dot{{display:inline-block;width:12px;height:12px;border-radius:50%;margin-right:5px}}@media(max-width:600px){{svg[viewBox^="0 0 700"] text{{font-size:21px}}}}nav a{{display:block;padding:7px 0;color:var(--blue);font-weight:600}}</style></head><body><main>
<section class="top"><h1>His mistakes, traced to his training pairs</h1>
{P("A pair shows him the same moment twice with one thing changed. In one the move works, in the other it can't.","<b>He learns the examples, not the rule behind them.</b> Where we showed examples he behaves. In the gaps between them he guesses.","Counts are questions, not separate tries: he is asked every few ticks, so one mistake can count several times. They come from the current model's 180 games since December 19.")}
<nav><a href="#heal">1. The heal, explained simply</a><a href="#test">2. Your theory, tested on other lessons</a><a href="#causes">3. Every mistake and its cause</a><a href="#bias">4. The bomber: what if we remove what works?</a><a href="#many">5. How many examples, how spread out</a><a href="#field">6. John's own field</a><a href="#off">7. Running away off camera</a><a href="#land">8. Landing dashes: where we stand</a><a href="#floor">9. Blocking an enemy on the floor</a><a href="#guard">10. When his guard is already broken</a><a href="#decide">11. Two things to decide</a><a href="#rest">12. Smaller answers</a></nav></section>
<section class="panel" id="heal"><h2>1. The heal, explained simply</h2>
{P("The heal costs 350 MP. Imagine teaching someone a price by only saying: &quot;19 is not enough. 275 to 325 is not enough. 376 is enough.&quot; You never mention 100. Ask about 100 and they guess.",f"That is what we did. I gave him the same {N} saved moments and changed only his MP. The line shows how often he picked the heal, in %.")}{heal}{KEY}
{table(["His MP","What we showed","What he does"],[["Up to 45","One &quot;no&quot;","Never heals. Right."],["65 to 255","Nothing","Heals 1 to 8 times in 40. Wrong every time."],["325","&quot;No&quot;, many times","Never heals. Right."],["360","&quot;Yes&quot; at 375 and 376","Heals 39 times in 40. Right."],["500","Nothing above 419","Heals only 14 times in 40, though he can pay."]])}
{P("So yes, you read it right: he remembers &quot;no&quot; at 275 to 325 and doesn't carry it down to 100.","<b>&quot;Cheap moves off the menu&quot;</b> was only about how I tested. At 100 MP he can also afford John's force field, so he often picked that, and it looked as if he had learned not to heal. I removed moves of 100 MP or less from the menu to see what he thinks of the heal itself.")}</section>
<section class="panel" id="test"><h2>2. Your theory, tested on other lessons</h2>
{P("Same test: the same 40 moments, one number changed.","<b>It holds in 4 of 5 lessons.</b> The icicle shows it isn't the only cause.")}
<h3>Henry's super arrow: examples spread out, lesson learned</h3>{P("Only 10 pairs, but the &quot;no&quot; side runs from 20 to 175 MP. Below the price he picked it in 4 of 440.")}{arrow}
<h3>Firen's explosion against his HP: spread out, learned</h3>{P("It costs 40 HP. With 86 pairs all over the low side he never picked it below 40 HP, and started right after.")}{exphp}
<h3>Firen's explosion against his MP: a gap, and he fails there</h3>{P("No &quot;no&quot; below 112 MP, and only 4 between 112 and 200. From 35 to 130 MP he picked it wrongly 35 times in 280. From 160 to 275: 2 in 160.")}{exp}
<h3>Running away near the wall: a gap, and he fails there</h3>{P("All 58 pairs had him right at the wall, 0 left behind him. At 0 he never runs. With 19 left he already does.")}{wall}{KEY}
<h3>The icicle: the exception</h3>{P("It costs 150 MP. Its &quot;no&quot; pairs reach from 11 to 125, yet he picks it at 85 MP in 6 of 40. So something else pushes it up, see the next part.")}
<h3>All priced moves together</h3>{P("For the 18 moves he likes to use, how often he picks one he can't pay for, by how far his MP is from the nearest example:")}
{bar([("Under 40 MP away",1.4,"1.4%",""),("40 to 100 MP away",7.0,"7.0%","r"),("More than 100 away",3.1,"3.1%, few cases","r")],8)}</section>
<section class="panel" id="causes"><h2>3. Every mistake and its cause</h2>
<h3>We left gaps between the examples</h3>
{table(["Mistake","How often","The gap"],[["Heals without the 350 MP","317 of 7,175 (4%)","Nothing between 19 and 275 MP"],["Explosion without the 300 MP","219 of 3,200 (7%)","Nothing below 112 MP. Most of these mistakes happen at 25 to 100."],["Runs away with 20 to 120 left behind him","366 of 4,325 (8%)","Only shown right at the wall"],["Louis transforms at 150 HP or more","177 of 1,536 (12%)","No pair at all last time. The first draft sat at 150 to 199 HP, but he mostly does it above 300."]])}
<h3>Other pairs pushed the move up</h3>
{table(["Mistake","How often","What pushed"],[["Icicle without the 150 MP","192 of 2,863 (7%)","<b>175 pairs</b> say &quot;the icicle works on a standing enemy, not on a frozen one&quot;. He always has enough MP in them, so they praise the icicle and never mention the price. Only 11 pairs do."],["Dashes at a calm enemy when landing","144 of 149 (97%)","36 pairs praised that dash. See part 8."],["Shoots from very close, 20 to 40 away","226 of 1,541 (15%)","Likely: 280 pairs say &quot;a shot misses at 0 to 9, but works at 20 to 39&quot;. They mean &quot;not inside him&quot; and he heard &quot;close is good&quot;. It goes badly: he lost 42 HP and dealt 4, on average, in 47 tries."]])}
<h3>No pair teaches it</h3>
{table(["Mistake","How often","Status"],[["Blocks an enemy on the floor, nothing coming","1,890 of 5,416 (35%)","Cause found, see part 9"],["Attacks or runs away with the enemy off camera","3,139 of 4,721 (66%)","In the draft, see part 7"],["Run or dash attack from 300 or more","410 of 8,986 (5%)","Behaviour stage. He does it as often from far as from near."]])}
<h3>Too few pairs</h3>
{table(["Mistake","How often","Status"],[["Flips up beside the stage edge","64 of 87 (74%), same as mid-stage","8 pairs. Passed on to the behaviour stage."],["Heals at full HP","Failed both checking pairs","5 pairs. Same."]])}
<h3>Learned well</h3>
{table(["Lesson","Mistakes in games","Pairs"],[["No block with a broken guard","0 of 1,182","145"],["No block against a run attack","0 of 153","55"],["No shot into an enemy John's field","0 of 61","82"],["No walking into that field","0 of 85","39"],["No weak punch at a falling enemy","3 of 700","14"],["No punch from 120 or more","157 of 13,948 (1%)","84"]])}</section>
<section class="panel" id="bias"><h2>4. The bomber: what if we remove what works?</h2>
{P("Your point is right, and it changed the plan. Looking only at the holes in the returning planes tells you to armour the wrong places. Here: adding pairs only where he fails, and dropping the ones where he behaves, could lose what he already does well.","It matters because <b>every training starts from the same base model.</b> He keeps nothing from last time. A lesson that isn't in the data again is gone.","So the draft now covers the <b>whole range</b>, including the values just under the price that worked last time. I also compared every other priced move with the last training, so spreading these didn't quietly take pairs from them:")}
<h3>John's heal (350 MP)</h3>{spread(HO,HN,350,500,MP,'Heal pairs before and now')}
<h3>Firen's explosion (300 MP)</h3>{spread(mv(DO,'special_explosion'),mv(DN,'special_explosion'),300,500,MP,'Explosion pairs before and now')}
<h3>Freeze's icicle (150 MP)</h3>{spread(mv(DO,'special_icicle'),mv(DN,'special_icicle'),150,500,MP,'Icicle pairs before and now')}
<h3>Louis's transform (only below 150 HP)</h3>{spread(LO,LN,150,500,MP,'Transform pairs before and now')}{KEY}
{P("<b>The 12 own-field pairs I cut are different.</b> No model has trained on any of the 24 yet, so they can't be what kept a mistake away. They were a new draft with a fault in it.")}{say("To be sure, after the training I'd ask him these same 40 moments again and compare the whole line, not only the places where he failed.")}</section>
<section class="panel" id="many"><h2>5. How many examples, how spread out</h2>
{P("For a move that costs 350 MP: no, we don't need every value. We need no big holes. An example about every 50 MP is enough, on both sides of the price:")}
{table(["Side","Where","Pairs"],[["Can't pay","one in each step of about 50, from 0 to 325","7 steps, 2 each"],["Can pay","375 to 500","3 steps, 5 each"]])}
{P("That is about 14 pairs for one move. The two sides don't need the same number of places, but both need some, or he learns &quot;376&quot; instead of &quot;350 and up&quot;.")}
<h3>How often he must see a lesson</h3>{bar([("Something new appears: a field, a broken guard",25,"mostly 10 to 80 times",""),("Compare two numbers: distance, HP, room",60,"55 to 200 times","r"),("MP against price, all moves together",100,"136 and 405 times","r")])}
{P("The next training shows each pair about twice. As a rule of thumb: 15 to 40 pairs for something new, 50 to 100 for comparing numbers, 10 to 15 for one more move in a lesson he already has. These are estimates from two trainings.",
"<b>Two lessons that were taught but didn't stick:</b> not punching at a stronger ball (13 pairs) and not shooting into Freeze's ice ball (9 pairs, then 25). They did go into the training. He just kept getting some of the test questions wrong.")}</section>
<section class="panel" id="field"><h2>6. John's own field</h2>
{P("I followed all 94 fields our John cast in 14 games, from the cast until they were gone (about 5 and a half seconds):")}
{bar([("When cast",51,"51 in front of him",""),("1 second later",91,"91 away",""),("2 seconds later",117,"117 away",""),("4 seconds later",233,"233 away","")],300)}
{P(f"He walks away from it. So a field far in front of him does happen, but he rarely shoots into it from there: 2 of 219 questions, against 15 of 296 when it is closer than 100. You were right to drop the far ones.",
f"The draft now has {len(OF)} pairs, down from 24. Every one is a real moment with <b>one field, close in front of him, and the enemy on his row behind it</b>. All double-field pairs are gone. Nearly all sit at about 51, because that is where he stands when he shoots into it.")}
<div class="cs">{cards}</div><p><small>Seen from above: blue is John, yellow his field, red the enemy. The light strip is John's row.</small></p></section>
<section class="panel" id="off"><h2>7. Running away off camera</h2>
{P("The camera follows our fighter. When the enemy is outside the picture, the state says so. That one line makes him run away, even with nothing coming at him:")}
<video controls muted playsinline loop autoplay src="data:video/mp4;base64,{clip}"></video><p><small>Game 12-23 02:02:02, ticks 40 to 168 (1 to 6 s). Dennis is off to the right. John runs left the whole time, from 391 to 1,211 away.</small></p>
<h3>The same moment as a drawing</h3>{trace}{P("Time runs down. White is what the camera shows. John takes the camera with him, so Dennis stays out of the picture and it goes on.")}
<h3>How much the line does</h3>{bar([("Enemy 380 or more away, no line",13,"runs away 13%",""),("Enemy off camera, with the line",32,"runs away 32%","r")],40)}
<h3>Why he does it</h3>{P("We never taught it on purpose. On December 12 we added pairs about the wall and about reach. The line happened to appear mostly in examples where running away worked, or where an attack failed. He linked &quot;off camera&quot; with &quot;run&quot;.")}
<h3>What you remembered, and what I'm asking</h3>{P("You said running away should go down when there's no room left behind him. That lesson exists: the wall pairs. But off camera he already runs least when he's near the wall, and most when he has plenty of room:")}
{bar([("Under 60 behind him",11,"11%",""),("60 to 200",30,"30%","r"),("200 to 400",34,"34%","r"),("400 or more",32,"32%","r")],40)}
<div class="cs">{stage(290,-1,"Now: he runs, and the enemy stays out of the picture","#bd2f1c")}{stage(290,1,"What the new pairs teach: walk or run toward him","#1c7445")}</div>
{say("Teaching it only near the wall would change little. I recommend lowering it off camera at any distance. It only applies while the enemy is off camera with nothing coming. On camera, running away stays as free as it is.")}</section>
<section class="panel" id="land"><h2>8. Landing dashes: where we stand</h2>
{table(["When","What happened"],[["December 19","36 pairs went into the training: &quot;enemy swinging: don't dash at him. Enemy calm: the dash works.&quot;"],["After it","He dashes at the enemy on 795 of 974 landing questions. From 120 or more with a calm enemy: 144 of 149. The December 12 model: 0 of 82."],["December 26","I took the 36 out and drafted a replacement: 20 pairs that call the dash wrong when it lands short of him."],["Same night","The reviewers rejected it: a dash that lands short can still be useful. You added &quot;or else he won't choose it at all&quot;."]])}
<h3>So today</h3>{P("<b>Nothing replaces them.</b> Both sets wait for the behaviour stage. The draft only keeps two small landing lessons: don't dash away when the stage edge cuts the dash short (60 pairs), and when to roll under a shot (6 pairs).","With the 36 gone the habit should drop, but that isn't proven until we train. The dash isn't good: in the next 1.5 seconds he loses far more than he deals. But doing nothing wasn't better (42 HP lost, 25 cases), so a good landing move is still to be found.")}{bar([("Lost after dashing from 120 or more",35,"35 HP","r"),("Dealt",4,"4 HP","")],50)}</section>
<section class="panel" id="floor"><h2>9. Blocking an enemy on the floor</h2>
{P("You asked for the cause, not a patch. I took 90 moments where he blocks with the enemy on the floor and nothing coming, and changed one fact at a time. If a fact caused it, the block would go away.")}
{bar([("As it was",98,"88 of 90","r"),("No field, ice or fire of ours around",89,"80","r"),("Enemy 350 away",82,"74","r"),("Enemy about to get up",77,"69","r"),("We are at 60 HP",80,"72","r"),("Told the enemy is standing",78,"70","r")])}
{P("<b>Nothing he sees causes it.</b> Block is simply what is left over:")}
<ul><li>About 295 pairs tell him attacks don't work on an enemy on the floor. Right, and he learned it.</li><li>None tells him what does work there. His 2,266 example moves from real games have <b>none</b> with the enemy on the floor.</li><li>Other pairs praise the block when a hit is coming. So with every attack ruled out, block wins.</li></ul>
{P("The models before December 12 blocked there in 0 of 11,255 questions. The December 12 model, after 756 pairs that praised the block: 59%. The current one: 35%.","Our own balls in play make it worse (62% against 31%). That part is already in the draft.")}{say("You don't want closing in taught there, and we don't: he already closes in on 44% of these questions by himself. Only 4 pairs praise it with the enemy down, by accident, in a lesson about force fields. What's left to praise is waiting, which he picks in 0.3%. That's the first thing to try at the behaviour stage.")}</section>
<section class="panel" id="guard"><h2>10. When his guard is already broken</h2>
{P("You're right, another block does nothing there, and he learned that: 0 of 1,182. But <b>no pair says what to do instead</b>.","There isn't much he can do. The break lasts about 3 ticks (0.1 s) before he can move, and the enemy is within 100 in 9 of 10 cases. In the next 1.5 seconds he got hurt in 86% of 991 breaks and lost 45 HP on average.")}
{table(["What he picked","Times","HP lost after"],[["Punch","291","47"],["Special","263","38"],["Jump attack","238","55"],["Walk in","84","39"],["Run away","14","22"]])}
{P("The jump attack is the worst of the common ones. Running away looks best, but 14 cases prove nothing. The better question is how not to get broken in the first place. Both go to the behaviour stage.")}</section>
<section class="panel" id="decide"><h2>11. Two things to decide</h2>
<h3>Pairs a saved game disagrees with</h3>{P("A pair says &quot;this move fails here&quot;. For some I can look up that exact moment in the real game and see what happened. In 26 he did the &quot;failing&quot; move and the enemy got hurt anyway.")}
{table(["Pairs","What they say","What I found","I'd"],[["21","Holding an enemy: a 5th punch is too late, the hold ends before you can throw","True, but the punch still hurts. In the next 2 seconds the enemy lost 34 HP after a 5th punch (89 times) and 26 after a throw (9 times).","<b>Take them out.</b> He already throws too early, and these say &quot;punch less&quot;. Holds are on the behaviour list."],["5","Don't attack an enemy off camera","Some shots hit him anyway. You ruled no exceptions, because viewers can't see him.","<b>Keep them.</b>"]])}
<h3>Too few checking pairs</h3>{P("Checking pairs are like exam questions we keep out of the homework. If a lesson has none, he may learn it or not, and we can't tell.")}
{table(["Lesson","Homework pairs","Exam pairs"],[["John's heal without the MP",str(len(HN)),"0"],["John's own field",str(len(OF)),"0"],["Flip up at the stage edge","10","1"],["Falling from a throw","5","1"],["Heal at full HP","5","2"],["Stop a drain move","24","3"]])}
{say("John has only 4 games on the exam side. I'd move a few John games from homework to exam before the full data build, so each lesson gets at least 4. No new games needed.")}</section>
<section class="panel" id="rest"><h2>12. Smaller answers</h2>
<h3>The name for balls and waves</h3>{P("From December 26: you said Woody's arc isn't a ball, and a name shouldn't be false. I suggested &quot;projectile&quot;. The reviewers rejected it because the quiz uses that word for balls and thrown weapons together. We landed on &quot;a normal energy shot&quot; and you agreed. You also said that if it's a big change for looks, it's fine to leave it. It touches about 220 lines, so it was left.","Would it have made a difference early on? Nobody trained with another name, so I can't prove it. He passes nearly all the checks that depend on the current words, so I doubt it. If you still want it, it goes in at the behaviour stage, before the full data build.")}
<h3>The field 10 to 11 off his row</h3>{P("Dropped, as you said.")}
<h3>We have seen this before</h3>
{table(["When","What the pairs did","What he did"],[["Dec 5","88 pairs pushed flipping up down","Stayed down in 99% of falls"],["Dec 12","756 pairs pushed block up","Block went from 0% to 45% of picks"],["Dec 12","The flute was shown as good at about 375 MP","Henry played it the moment he had 350"],["Dec 15","Ice blast and fire ball were left out of the price pairs","Ice blast without MP: 16%. After 11 pairs: 2%."],["Dec 19","36 landing pairs praised the dash","Dashes at the enemy on nearly every landing"]])}</section></main></body></html>'''
open('scratch/pages-1227/gaps.html','w',encoding='utf8').write(H);print(len(H),'own field',len(OF),'heal',len(HO),len(HN),sorted(b for b,_ in HN))
