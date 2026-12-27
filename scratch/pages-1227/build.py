# build.py: fills the drawings into gaps.body.html (short and visual; the longer text, Helium's rewrite corrected by helium/fix.py, is gaps.long.body.html) and writes gaps.html (improved in place 12-27 evening after the owner's notes): why he makes a mistake, tested on five lessons; what each count means; own-field pairs; running away off camera;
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
T='font-size:'
def svg(w,h,label,body): return f'<svg viewBox="0 0 {w} {h}" role="img" aria-label="{label}" class="d">{body}</svg>'
R=lambda x,y,w,h,f,o=1,r=0:f'<rect x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" fill="{f}" fill-opacity="{o}" rx="{r}"/>'
C1=lambda x,y,r,f,o=1:f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r}" fill="{f}" fill-opacity="{o}"/>'
TX=lambda x,y,t,a='start',f='#13203f',z=15:f'<text x="{x:.1f}" y="{y:.1f}" text-anchor="{a}" style="fill:{f};font-size:{z}px">{t}</text>'
RED,GRN,BLU,GLD,GRY='#bd2f1c','#1c7445','#1c4db8','#f0b400','#8b98b5'
def curve(V,N,X,Y): return '<polyline fill="none" stroke="#1c4db8" stroke-width="3.5" stroke-linejoin="round" points="'+' '.join(f'{X(m):.1f},{Y(100*a/N):.1f}' for m,a,_ in V)+'"/>'
def idea():
    b=R(0,34,360,12,'#c9d6ea',1,6)+R(70,34,150,12,RED,.28)
    for x in(20,45,65,225,245,262): b+=C1(x,40,8,RED)
    for x in(300,322,345): b+=C1(x,40,8,GRN)
    return svg(360,84,'Examples on a line with a gap in the middle',b+TX(145,22,'no examples: he guesses','middle',RED)+TX(42,72,'&quot;no&quot;','middle',RED)+TX(244,72,'&quot;no&quot;','middle',RED)+TX(322,72,'&quot;yes&quot;','middle',GRN))
def healfig():
    N,V=S1['special_heal_self|no option of 100 MP or less'];X=lambda m:12+m*336/500;Y=lambda p:150-p*1.15
    b=R(X(20),30,X(274)-X(20),120,RED,.13)+f'<line x1="12" x2="348" y1="150" y2="150" stroke="#8b98b5"/><line x1="{X(350):.0f}" x2="{X(350):.0f}" y1="14" y2="184" stroke="#13203f" stroke-dasharray="4 4"/>'+curve(V,N,X,Y)
    b+=TX(X(147),50,'no examples','middle',RED)+TX(X(147),70,'he guesses','middle',RED)+TX(X(350)+5,24,'350')
    for lo,hi in H9: b+=C1(X(lo),170,6,RED,.55)+C1(X(hi),170,6,GRN,.55)
    return svg(360,206,'How often he picks the heal at each MP: small wrong peaks where no example was shown',b+''.join(TX(X(m),202,m,'middle') for m in(0,100,200,300))+TX(348,202,'500 MP','end'))
def mini(t,V,N,no,yes,line,top,unit,ok):
    X=lambda m:10+min(m,top)*300/top;Y=lambda p:112-p*1.2;b=R(0,0,320,178,'#fff',.55,8)+R(0,0,7,178,GRN if ok else RED)+f'<line x1="10" x2="310" y1="112" y2="112" stroke="#8b98b5"/>'
    if line: b+=f'<line x1="{X(line):.0f}" x2="{X(line):.0f}" y1="34" y2="140" stroke="#13203f" stroke-dasharray="4 4"/>'+TX(X(line)+4,46,f'{line}',z=13)
    b+=curve([v for v in V if v[0]<=top],N,X,Y)
    for v in no: b+=C1(X(v),130,5,RED,.5)
    for v in yes: b+=C1(X(v),130,5,GRN,.4)
    return svg(320,178,t,b+TX(16,22,t)+TX(16,162,ok or 'gap: he fails there',f=GRN if ok else RED)+TX(310,162,unit,'end',z=13))
def minis():
    a=lambda m:vals(T9,'mp_unaffordable_special',m);o=''
    k=S2['super arrow by MP'];q=a('special_super_arrow');o+=mini("Henry's super arrow",k[1],k[0],[x for x,_ in q],[y for _,y in q],200,500,'MP','spread out: learned')
    k=S2['explosion by HP'];o+=mini("Firen's explosion, by HP",k[1],k[0],[x for x,_ in hpv],[y for _,y in hpv],40,250,'HP','spread out: learned')
    k=S2['explosion by MP'];q=a('special_explosion');o+=mini("Firen's explosion, by MP",k[1],k[0],[x for x,_ in q],[y for _,y in q],300,500,'MP','')
    k=S2['run away by room behind'];o+=mini('Running away near the wall',k[1],k[0],[0]*4,[],None,200,'room behind him','')
    n,k=S1[ICE];q=a('special_icicle');o+=mini("Freeze's icicle: the exception",k,n,[x for x,_ in q],[y for _,y in q],150,500,'MP','').replace('gap: he fails there','no gap, still fails')
    return '<div class="ms">'+o+'</div>'
ICE=next(k for k in S1 if k.startswith('special_icicle') and 'as asked' in k)
CA=[('Reads the last two digits',RED,[('Heals without the 350 MP',4,'317 of 7,175. 94% of them at MP ending in 50 to 99, like 375. See part 1.'),('Icicle without the 150 MP',7,'192 of 2,863. 95% of them at 50 to 99 MP, like 175.'),('Explosion without the 300 MP',7,'219 of 3,200. The digits explain only part of it.')]),
('Only shown right at the limit',RED,[('Louis transforms at 150 HP or more',12,'177 of 1,536. No pair last time. Most happen above 300 HP.'),('Runs away with little room (20 to 120)',8,'366 of 4,325. We only showed him right at the wall.')]),
('Other pairs praise the move',GLD,[('Dashes at a calm enemy when landing',97,'144 of 149. 36 pairs praised that dash. They are out now, see part 8.'),('Shoots from very close, 20 to 40 away',15,'226 of 1,541. Likely: 280 pairs say a shot works at 20 to 39. In 47 tries he lost 42 HP and dealt 4, on average.')]),
('Nothing teaches it',BLU,[('Attacks or runs away off camera',66,'3,139 of 4,721. Pairs are in the draft, see part 7.'),('Blocks an enemy on the floor',35,'1,890 of 5,416, with nothing coming. See part 9.'),('Run or dash attack from 300 or more',5,'410 of 8,986. As often from far as from near. Goes to the behaviour stage.')]),
('Too few pairs',GRY,[('Flips up beside the stage edge',74,'64 of 87, the same as mid-stage. 8 pairs last time, 10 in the draft. Goes to the behaviour stage.')])]
def causes(): return ''.join(f'<h3><span class="dot" style="background:{c}"></span>{h}</h3>'+''.join(f'<details class="r"><summary><span>{a}</span><span class="t"><i style="width:{v}%;background:{c}"></i></span><b>{v}%</b></summary><p>{w}</p></details>' for a,v,w in L) for h,c,L in CA)
def sp(old,new,line,name):
    X=lambda m:12+m*336/500;b=f'<line x1="{X(line):.0f}" x2="{X(line):.0f}" y1="4" y2="92" stroke="#13203f" stroke-dasharray="4 4"/>'
    for y,l,Q in((20,'Before',old),(64,'Now',new)):
        b+=TX(12,y,l,z=13)+''.join(C1(X(p),y+13,6.5,RED,.45)+C1(X(q),y+13,6.5,GRN,.45) for p,q in Q)
    return svg(360,112,name,b+''.join(TX(X(m),108,m,'middle',z=13) for m in(0,100,200,300,400))+TX(348,108,500,'end',z=13))
def ruler():
    X=lambda m:12+m*336/500;b=R(12,40,336,6,'#b9c6dc',1,3)+f'<line x1="{X(350):.0f}" x2="{X(350):.0f}" y1="16" y2="70" stroke="#13203f" stroke-width="2"/>'+TX(X(350),13,'price 350','middle')
    for m in(23,70,117,164,211,258,305): b+=C1(X(m),43,9,RED)
    for m in(395,438,480): b+=C1(X(m),43,9,GRN)
    return svg(360,92,'Examples about every 50 MP on both sides of the price',b+TX(X(164),82,'can&#39;t pay: 7 steps','middle',RED)+TX(X(432),82,'can pay: 3','middle',GRN))
def walk():
    b='';X=lambda d:300-d
    for i,(d,l) in enumerate(((51,'cast'),(91,'1 s'),(117,'2 s'),(233,'4 s'))):
        y=22+i*34;b+=R(48,y-12,312,24,'#e9f1fb' if i%2 else '#cfe0f3')+TX(4,y+5,l,z=14)+R(297,y-12,7,24,GLD,1,3)+C1(X(d),y,9,BLU)+f'<line x1="{X(d)+11}" x2="294" y1="{y}" y2="{y}" stroke="{BLU}" stroke-dasharray="3 4"/>'+TX(X(d)-14,y+5,d,'end',z=14)
    return svg(360,150,'John walks away from his field: 51, 91, 117 and 233 away',b)
def landing():
    b=''
    for x,v,t,u,c in((60,0,'Dec 12','no pairs',GRY),(180,97,'Dec 19','36 pairs praise it',RED),(300,None,'Next','pairs taken out',GRN)):
        h=0 if v is None else v*1.1
        b+=(R(x-32,140-h,64,max(h,3),c,1,3)+TX(x,132-h,f'{v}%','middle',z=17)) if v is not None else f'<rect x="{x-32}" y="60" width="64" height="80" fill="none" stroke="{GRN}" stroke-width="2.5" stroke-dasharray="6 5" rx="3"/>'+TX(x,108,'?','middle',GRN,26)
        b+=TX(x,160,t,'middle')+TX(x,178,u,'middle',z=12.5)
    return svg(360,184,'Landing dash: 0 percent, then 97 percent after 36 pairs, unknown after the next training',b+'<line x1="10" x2="350" y1="140" y2="140" stroke="#13203f"/>')
def floorfig():
    b=''
    for i,(t,s,c,v) in enumerate((('Attack','299 pairs, but not on his menu',GRY,None),('Close in','not marked at all',BLU,44),('Block','praised by 227 pairs',RED,35),('Run away','not taught here',GRY,11),('Wait','never shown as good',GRN,.3))):
        y=6+i*46;b+=R(0,y,360,40,'#fff',.6,6)+TX(10,y+18,t,z=16)+TX(10,y+34,s,f='#4a5877',z=12.5)
        b+=(f'<line x1="8" x2="66" y1="{y+13}" y2="{y+13}" stroke="{RED}" stroke-width="3"/>' if v is None else R(170,y+10,max(3,v*2.9),20,c,1,3)+TX(176+max(3,v*2.9),y+26,f'{v}%'))
    return svg(360,238,'What he picks with the enemy on the floor: close in 44 percent, block 35, run away 11, wait 0.3',b)+'<p><small>5,927 questions in 192 games. The rest are other moves.</small></p>'
EX=[("Heal without the MP",len(HN),0),("John's own field",len(OF),0),('Flip at the stage edge',10,1),('Falling from a throw',5,1),('Heal at full HP',5,2),('Stop a drain move',24,3)]
def exam():
    b=''
    for i,(t,a,e) in enumerate(EX):
        y=20+i*27;b+=TX(0,y+5,t,z=14)+''.join(R(172+k*28,y-9,22,18,GRN if k<e else '#fff',1 if k<e else .5,3)+f'<rect x="{172+k*28}" y="{y-9}" width="22" height="18" rx="3" fill="none" stroke="{GRN if k<e else RED}" stroke-width="1.8"/>' for k in range(4))+TX(292,y+5,f'{e} of 4',z=14)
    return svg(360,176,'Checking pairs per lesson, 4 wanted',b)
# 12-28: his confidence in steps of 5 MP, the December 12 model beside the one that plays now (gaps-1227/digits.py), and the heal in play by the last two digits (digitsplay.py).
DG={k:json.load(open(f'scratch/gaps-1227/digits-{f}.json')) for k,f in (('t9','t9'),('a','t8'),('b','t8b'))}
def two(mv,cost,title,top=80):
    new=DG['t9'][mv];old=(DG['a'].get(mv) or DG['b'].get(mv));X=lambda m:12+m*336/500;Y=lambda q:168-100*q*138/top
    ln=lambda V,c,w:f'<polyline fill="none" stroke="{c}" stroke-width="{w}" stroke-linejoin="round" points="'+' '.join(f'{X(v):.1f},{Y(q):.1f}' for v,q in V)+'"/>'
    g=TX(12,18,title,z=16)+f'<line x1="12" x2="348" y1="168" y2="168" stroke="#8b98b5"/><line x1="{X(cost):.0f}" x2="{X(cost):.0f}" y1="28" y2="168" stroke="#13203f" stroke-dasharray="4 4"/>'+ln(old,'#7a879f',4)+ln(new,BLU,3)
    return svg(360,196,f'{title}: the December 12 model and the present one at each MP',g+''.join(TX(X(m),190,m,'middle',z=13) for m in(0,100,200,300,400))+TX(348,190,'500 MP','end',z=13))
LEG='<p class="k"><span><i class="dot" style="background:#7a879f"></i>December 12</span> <span><i class="dot" style="background:#1c4db8"></i>now</span></p>'
def play():
    V=[(0,0),(25,1),(50,5),(75,13),(100,1),(125,0),(150,8),(175,7),(200,0),(225,0),(250,4),(275,0),(300,0),(325,0)];g=''
    for v,q in V:
        x=10+v/25*24.5;h=max(2,q*9);g+=R(x,140-h,19,h,RED if v%100>=50 else GRY,1,3)+(TX(x+9.5,134-h,f'{q}%','middle',z=13) if q else '')
    return svg(360,186,'Wrong heals by MP: high at 50 to 99 and at 150 to 199, near zero elsewhere',g+''.join(TX(10+v/25*24.5,162,v,z=13) for v in(0,50,100,150,200,250,300))+TX(350,182,'MP','end',z=13))
FIG=dict(two=two('special_heal_self',350,'The heal')+LEG,three=two('special_explosion',300,"Firen's explosion")+two('special_super_arrow',200,"Henry's super arrow",50)+LEG,play=play(),causes=causes(),sheal=sp(HO,HN,350,'Heal pairs before and now'),sexp=sp(mv(DO,'special_explosion'),mv(DN,'special_explosion'),300,'Explosion pairs before and now'),slouis=sp(LO,LN,150,'Transform pairs before and now'),
 sice=sp(mv(DO,'special_icicle'),mv(DN,'special_icicle'),150,'Icicle pairs before and now'),ruler=ruler(),walk=walk(),cards=f'<div class="cs">{cards}</div>',clip=f'<video controls muted playsinline loop autoplay src="data:video/mp4;base64,{clip}"></video>',
 stages='<div class="cs">'+stage(290,-1,"Now: he runs, and the enemy stays out of the picture","#bd2f1c")+stage(290,1,"New: walk or run toward him","#1c7445")+'</div>',trace=trace,landing=landing(),floor=floorfig())
import re
B=open('scratch/pages-1227/gaps.body.html',encoding='utf8').read();used=[]
B=re.sub(r'\[\[FIG:(\w+)\]\]',lambda m:(used.append(m[1]),FIG[m[1]])[1],B);assert sorted(used)==sorted(FIG),set(FIG)^set(used)
B=B.replace('[[KEY]]',KEY.replace('a pair says no here','example: no').replace('a pair says yes here','example: yes'))
B=re.sub(r'\[\[YN:(\d)\]\]',lambda m:f'<div class="yn"><label><input type="radio" name="d{m[1]}" value="yes"><span>Yes</span></label><label><input type="radio" name="d{m[1]}" value="no"><span>No</span></label></div>',B)
# Panels stick and the next one slides over the last (the look of the council page of 12-26). A panel taller than the screen is read to its end first.
JS="""const P=[...document.querySelectorAll('.panel')],tops=()=>P.forEach(p=>p.style.top=Math.min(0,innerHeight-p.offsetHeight)+'px');
const go=(id,smooth)=>{const i=P.findIndex(p=>p.id===id);if(i<0)return;let y=document.querySelector('main').offsetTop+document.querySelector('.top').offsetHeight;for(let k=0;k<i;k++)y+=P[k].offsetHeight;scrollTo({top:y,behavior:smooth&&!matchMedia('(prefers-reduced-motion:reduce)').matches?'smooth':'auto'})};
document.querySelectorAll('nav a').forEach(a=>a.onclick=e=>{e.preventDefault();history.replaceState(null,'',a.hash);go(a.hash.slice(1),true)});
const Q=['Hide moves he cannot pay for','Cut the 299 floor pairs to about 30','Broken-guard pairs stop praising block','Take out the fifth-punch pairs','Neon and Grok review it now'],out=document.getElementById('out');document.getElementById('f').onchange=()=>{out.value=Q.map((q,i)=>{const v=document.querySelector(`[name=d${i+1}]:checked`);return `${i+1}. ${q}: ${v?v.value:'no answer yet'}`}).join(String.fromCharCode(10))};
document.getElementById('copy').onclick=async e=>{try{await navigator.clipboard.writeText(out.value);e.target.textContent='Copied'}catch{out.select();e.target.textContent='Select and copy'}};
const ro=new ResizeObserver(tops);P.forEach(p=>ro.observe(p));addEventListener('resize',tops);tops();if(location.hash)addEventListener('load',()=>go(location.hash.slice(1)));"""
H=f'''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>His mistakes, and the training pairs behind them</title><style>{css}
.tw{{overflow-x:auto;margin:12px 0}}table{{border-collapse:collapse;width:100%;font-size:16px}}th,td{{text-align:left;padding:8px 10px 8px 0;border-bottom:1px solid #b9c6dc;vertical-align:top}}svg{{display:block;width:100%;height:auto;margin:8px 0}}svg text{{font:600 14px "Segoe UI",Roboto,sans-serif;fill:#13203f}}
.cs{{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:16px}}small{{color:var(--soft);font-size:14px}}.dot{{display:inline-block;width:12px;height:12px;border-radius:50%;margin-right:5px}}@media(max-width:600px){{svg[viewBox^="0 0 700"] text{{font-size:21px}}}}.d{{max-width:560px}}svg.d text{{font-weight:600}}.ans{{font-size:20px;line-height:1.4;margin:6px 0 14px}}.ms{{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px}}.ms svg{{margin:0}}
details{{border-top:1px solid #b9c6dc;margin-top:14px}}summary{{cursor:pointer;padding:11px 0;min-height:44px;font-weight:700;color:var(--blue)}}details.r{{margin:0}}details.r summary{{display:grid;grid-template-columns:minmax(0,46%) 1fr 46px;gap:10px;align-items:center;color:var(--ink);font-weight:600;list-style:none;line-height:1.3}}details.r summary::-webkit-details-marker{{display:none}}.t{{height:20px;background:rgba(19,32,63,.08);border-radius:3px}}.t i{{display:block;height:20px;min-width:3px;border-radius:3px}}details.r b{{text-align:right}}
fieldset{{border:0;border-top:1px solid #b9c6dc;padding:14px 0 16px;margin:0}}legend{{float:left;width:100%;font-weight:700;font-size:18px;padding:0}}legend+*{{clear:both}}.yn{{display:flex;gap:10px;margin-top:10px}}.yn label{{flex:1;max-width:160px;cursor:pointer}}.yn input{{position:absolute;opacity:0}}.yn span{{display:block;text-align:center;padding:11px;border:2px solid var(--ink);border-radius:6px;font-weight:700;background:#fff}}.yn input:checked+span{{background:var(--ink);color:#fff}}.yn input:focus-visible+span{{outline:3px solid var(--blue);outline-offset:2px}}textarea{{width:100%;min-height:140px;font:15px/1.5 inherit;font-family:inherit;padding:10px;border:1px solid var(--soft);border-radius:6px;background:#fff;color:var(--ink)}}
nav{{columns:2;column-gap:18px}}nav a{{display:block;padding:7px 0;color:var(--blue);font-weight:600;break-inside:avoid;line-height:1.3}}</style></head><body><main>
{B}</main><script>{JS}</script></body></html>'''
open('scratch/pages-1227/gaps.html','w',encoding='utf8',newline='\n').write(H);print(len(H),'own field',len(OF),'heal',len(HO),len(HN))
