# build.py: fills the drawings into gaps.body.html (Helium's rewrite of 12-27, corrected by helium/fix.py) and writes gaps.html (improved in place 12-27 evening after the owner's notes): why he makes a mistake, tested on five lessons; what each count means; own-field pairs; running away off camera;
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
FIG=[heal,arrow,exphp,exp,wall,spread(HO,HN,350,500,MP,'Heal pairs before and now'),spread(mv(DO,'special_explosion'),mv(DN,'special_explosion'),300,500,MP,'Explosion pairs before and now'),
 spread(mv(DO,'special_icicle'),mv(DN,'special_icicle'),150,500,MP,'Icicle pairs before and now'),spread(LO,LN,150,500,MP,'Transform pairs before and now'),f'<div class="cs">{cards}</div>',
 f'<video controls muted playsinline loop autoplay src="data:video/mp4;base64,{clip}"></video>',trace,'<div class="cs">'+stage(290,-1,"Now: he runs, and the enemy stays out of the picture","#bd2f1c")+stage(290,1,"What the new pairs teach: walk or run toward him","#1c7445")+'</div>']
import re
B=open('scratch/pages-1227/gaps.body.html',encoding='utf8').read();B,k=re.subn(r'\[\[FIG(\d+):[^\n]*\]\]',lambda m:FIG[int(m[1])-1],B);assert k==len(FIG)==13
# Panels stick and the next one slides over the last (the look of the council page of 12-26). A panel taller than the screen is read to its end first.
JS="""const P=[...document.querySelectorAll('.panel')],tops=()=>P.forEach(p=>p.style.top=Math.min(0,innerHeight-p.offsetHeight)+'px');
const go=(id,smooth)=>{const i=P.findIndex(p=>p.id===id);if(i<0)return;let y=document.querySelector('main').offsetTop+document.querySelector('.top').offsetHeight;for(let k=0;k<i;k++)y+=P[k].offsetHeight;scrollTo({top:y,behavior:smooth&&!matchMedia('(prefers-reduced-motion:reduce)').matches?'smooth':'auto'})};
document.querySelectorAll('nav a').forEach(a=>a.onclick=e=>{e.preventDefault();history.replaceState(null,'',a.hash);go(a.hash.slice(1),true)});
const ro=new ResizeObserver(tops);P.forEach(p=>ro.observe(p));addEventListener('resize',tops);tops();if(location.hash)addEventListener('load',()=>go(location.hash.slice(1)));"""
H=f'''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>His mistakes, and the training pairs behind them</title><style>{css}
.tw{{overflow-x:auto;margin:12px 0}}table{{border-collapse:collapse;width:100%;font-size:16px}}th,td{{text-align:left;padding:8px 10px 8px 0;border-bottom:1px solid #b9c6dc;vertical-align:top}}svg{{display:block;width:100%;height:auto;margin:8px 0}}svg text{{font:600 14px "Segoe UI",Roboto,sans-serif;fill:#13203f}}
.cs{{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:16px}}small{{color:var(--soft);font-size:14px}}.dot{{display:inline-block;width:12px;height:12px;border-radius:50%;margin-right:5px}}@media(max-width:600px){{svg[viewBox^="0 0 700"] text{{font-size:21px}}}}nav a{{display:block;padding:7px 0;color:var(--blue);font-weight:600}}</style></head><body><main>
{B}</main><script>{JS}</script></body></html>'''
open('scratch/pages-1227/gaps.html','w',encoding='utf8',newline='\n').write(H);print(len(H),'own field',len(OF),'heal',len(HO),len(HN))
