# build.py: writes block.html (the 47 answers an automatic block or step replaced: the real clip beside a replay of his answer) and offcam.html (shots at an enemy really off camera). Run from jev-harness: python scratch/pages-1226/whatif/build.py
import json,io,base64,re
from PIL import Image
G='C:/LF2-Remastered/LF2-Remastered(The Game)/resources/app/_res_pngs/sys/';D='scratch/pages-1226/';b64=lambda b:base64.b64encode(b).decode()
W=json.load(open('scratch/audit-1226/whatif.json'));J={}
def dat(n):
    if n not in J:
        j=json.load(open(f'build/{n}.json',encoding='utf8'));f=j['frames'];j['F']=f if isinstance(f,dict) else {str(x['id']):x for x in f};S=[]
        for s in j['header']['sprites']:
            m=re.match(r'file\((\d+)-(\d+)\) sys/(\S+) w (\d+) h (\d+) row (\d+) col (\d+)',s);S.append((int(m[1]),int(m[2]),m[3],*map(int,m.groups()[3:])))
        j['S']=S;J[n]=j
    return J[n]
sprites={}
def spr(n,fid):
    n=n if n=='louisEX' else n.lower();k=f'{n}:{fid}'
    if k in sprites: return k
    j=dat(n);fr=j['F'].get(str(fid))
    if not fr: return None
    p=fr['pic'];s=next((s for s in j['S'] if s[0]<=p<=s[1]),None)
    if not s: return None
    q=p-s[0];w,h=(s[3]+0)*3,(s[4]+0)*3
    im=Image.open(G+s[2]+'.png').convert('RGBA');cw,ch=im.width//s[5],im.height//s[6];x,y=q%s[5]*cw,q//s[5]*ch
    im=im.crop((x,y,x+cw-1,y+ch-1));im=im.resize((max(1,round(im.width/2)),max(1,round(im.height/2))),Image.LANCZOS)
    sprites[k]=(im,fr.get('centerx') or j['header'].get('default_centerx',44),fr.get('centery') or j['header'].get('default_centery',79));return k
GR={'beat':[20,24,34,36],'safe':[5],'even':[12,35],'same':[1,4,11,25,26,40],'again':[14,23,32,33,39,41,42,44],'cant':[21,27,38]}
used={x for v in GR.values() for x in v};GR['hit']=[w['n'] for w in W if w['n'] not in used];assert sum(map(len,GR.values()))==47
PN={'run_out':'run away','run_in':'run in','close_in':'walk in to punch','close_distance':'walk closer','shoot':'throw a star','land_dash_toward':'dash at the enemy on landing'}
pn=lambda p:PN.get(p,p.replace('special_','').replace('_',' '))
SN={'deep_ball':"Deep's wave",'rudolf_weapon':"Rudolf's star",'henry_arrow1':"Henry's arrow",'firen_flame':"Firen's flame",'john_biscuit':"John's disk",'henry_wind':"a gust of wind",'weapon1':'a stone','weapon3':'a wooden box','weapon9':'a thrown blade'}
sn=lambda n:SN.get(n,'the energy ball')
C=[]
for w in W:
    r=w['rep'];n=w['n']
    if n in(5,18,19,29): r=None
    T=w['tally'];N=w['N'];good=sum(v for k,v in T.items() if k.split(' ')[0] in('returns','shot','knocks','burns'));hit=T.get('hit',0)+sum(v for k,v in T.items() if 'then hit' in k)
    first=w['shots'][0][0] if w['shots'] else None;low=min(h for _,h in w['realF']);lost=max(0,round(w['hp0']-low))
    g=next(k for k,v in GR.items() if n in v)
    txt={'beat':f"In {good} of {N} replays, his {pn(w['pick'])} meets {sn(first)} before it touches him.",'safe':f"In {T.get('untouched',0)} of {N} replays nothing touches him.",'even':f"A coin toss: hit in {T.get('hit',0)} of {N} replays, fine in {good+T.get('blocked',0)}.",'same':"He was already in a block and couldn't leave it yet, so the shot lands on his block either way.",'again':f"He'd be asked again before it matters in {T.get('asked again',0)} of {N} replays.",'cant':"The move couldn't come out at all.",'hit':f"In {T.get('hit',0)} of {N} replays, {sn(first)} hits him first."}[g]
    if n==5: txt="His own force field stood between him and the ball, and sent it back. So the energy blast was safe, and our block only delayed it."
    if n in(18,19): txt="Many punch first walks him onto Firen's row, and the second fire ball is flying along that row. So his own answer leads into it. Our code made it worse: it had stepped him clear, then stepped him back down. He had 42 HP and died."
    if n==21: txt="Transform only works below 150 HP. Louis had 395."
    if n in(27,38): txt=f"Explosion costs 300 MP. He had {w['mp']}."
    if n==26: txt+=f" Explosion also costs 300 MP, and he had {w['mp']}."
    if n==29: txt="He was still in the air with the ball one tick away. Nothing he picked could change that."
    if n in(41,42): txt+=" The flame was passing beside him, not at him."
    fr=None
    if r:
        fr=[]
        for i,f in enumerate(r['F'][:20]):
            e=w['foeF'][i] if i<len(w['foeF']) else None
            fr.append([spr(w['who'],f[0]),f[1],f[2],f[3],[[spr(s[0],s[1]),s[2],s[3],s[4],s[5]] for s in f[4] if s and spr(s[0],s[1])],[[spr(o[0],o[1]),o[2],0,-30,o[3]] for o in f[5] if spr(o[0],o[1])],[spr(e[0],e[1]),e[2],e[3],e[4],e[5]] if e and spr(e[0],e[1]) else None])
    end=None
    if r: end=[r['beat']['k'],'beat'] if r['beat'] else [r['hits'][0]['k'],'block' if r['hits'][0]['blocked'] else 'hit'] if r['hits'] else None
    C.append(dict(n=n,g=g,who=w['who'],foe=w['foe'],pick=pn(w['pick']),kind='step' if w['kind']=='step' else 'block',txt=txt,lost=lost,fr=fr,end=end,v=b64(open(f'{D}whatif/clips/{n}.mp4','rb').read())))
def atlas():
    ks=list(sprites);x=y=h=0;W0=2400;P={}
    for k in ks:
        im,cx,cy=sprites[k]
        if x+im.width>W0: x=0;y+=h+2;h=0
        P[k]=(x,y,im.width,im.height,cx,cy);x+=im.width+2;h=max(h,im.height)
    A=Image.new('RGBA',(W0,y+h));[A.paste(sprites[k][0],P[k][:2]) for k in ks];b=io.BytesIO();A.save(b,'WEBP',quality=80);return P,b64(b.getvalue())
P,A=atlas();css=open(D+'whatif/page.css',encoding='utf8').read()
def out(src,dst,data,**kw):
    h=open(D+src,encoding='utf8').read().replace('/*CSS*/',css).replace('/*DATA*/',json.dumps(data,separators=(',',':')))
    for k,v in kw.items(): h=h.replace(k,v)
    open(D+dst,'w',encoding='utf8',newline='\n').write(h);print(dst,round(len(h)/1e6,1),'MB')
out('whatif/block.src.html','whatif/block.html',{'C':C,'G':GR,'P':P},ATLAS='data:image/webp;base64,'+A)
O=json.load(open(D+'offcam/clips.json'));note={'00-33-11-48':'blocked. Firen never moved.','01-15-49-32':'blocked. Rudolf never moved.','00-31-44-54':'a clean hit. Deep ran 225 toward him and into the ball.','00-23-01-241':'a clean hit. Henry ran back into it, 344 from where he stood.','01-45-42-10':'a clean hit. Louis was still standing around at the start of the round.','00-31-44-442':'nothing.','00-33-11-102':'nothing.','00-34-48-50':'nothing.','00-57-24-1306':'nothing.','00-58-58-52':'nothing.','00-28-01-1691':'a clean hit, but Rudolf was on screen the whole time. The line said he was off.'}
out('offcam/offcam.src.html','offcam/offcam.html',[dict(id=o['id'],t=f"{o['who']} at {o['foe']}, {round(o['dist'])} away",pick=pn(o['pick']),note=note[o['id']],k='clean' if o['hit'] and not o['hit']['blocked'] else 'blocked' if o['hit'] else 'miss',wrong=o['id']=='00-28-01-1691',v=b64(open(f"{D}offcam/clips/{o['id']}.mp4",'rb').read())) for o in O])
