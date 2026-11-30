"""Builds neon-plan/reviews/dennis-chaser.html (the owner asked to see the move, 11-27): Dennis's chase ball (D^A) and
Rudolf's star, played tick by tick from the game's own sprites and frame data (waits, dvx, injury, fall).
  python -I neon-plan/scratch-r7/chaser_artifact.py
"""
import base64, io, json, re
from PIL import Image

APP = "C:/LF2-Remastered/LF2-Remastered(The Game)/resources/app"
OUT = "C:/LF2-Remastered/neon-plan/reviews/dennis-chaser.html"

def sheet(name):
    meta = json.load(open(f"{APP}/_res_pngs/sys/{name}.json", encoding="utf8"))["frames"]
    img = Image.open(f"{APP}/_res_pngs/sys/{name}.png").convert("RGBA")
    rects = sorted(meta.items(), key=lambda kv: int(re.search(r"-(\d+)\.png$", kv[0]).group(1)))
    return img, [r["frame"] for _, r in rects]

def crop(name, idx, scale):
    img, rects = sheet(name)
    f = rects[idx]
    im = img.crop((f["x"], f["y"], f["x"] + f["w"], f["y"] + f["h"]))
    im = im.resize((max(1, int(im.width * scale)), max(1, int(im.height * scale))), Image.LANCZOS)
    b = io.BytesIO(); im.save(b, "PNG")
    return "data:image/png;base64," + base64.b64encode(b.getvalue()).decode()

def frames(name):
    t = open(f"{APP}/_res_data/{name}-r.txt", encoding="latin1").read()
    out = {}
    for m in re.finditer(r"<f (\d+) (\S*)(.*?)f>", t, re.S):
        b = m.group(3); g = lambda k, s=b: (re.search(rf"\b{k} (-?\d+)", s) or [None, None])[1]
        i = re.search(r"<i (.*?)i>", b, re.S)
        out[int(m.group(1))] = dict(pic=int(g("pic")), wait=int(g("wait") or 0), next=int(g("next") or 0),
                                    dvx=int(g("dvx") or 0), injury=i and g("injury", i.group(1)), fall=i and g("fall", i.group(1)))
    return out

S = 1 / 3  # the sheets are drawn at 3x the game's pixels
den, cha, rud, stw = frames("dennis"), frames("dennis_chase"), frames("rudolf"), frames("rudolf_weapon")
def chain(F, start, stop_at=None, limit=40):
    seq, n, seen = [], start, set()
    while n in F and len(seq) < limit:
        seq.append(n)
        if n == stop_at: break
        n = F[n]["next"]
        if n in (999, 1000): break
    return seq
cast = chain(den, 295)
fly = chain(cha, 0, limit=14)
star = chain(stw, 40, limit=16)
throw = [f for f in range(60, 70) if f in rud][:6]
data = {
  "dennis": [dict(f=f, wait=den[f]["wait"], img=crop("dennis-r_2", den[f]["pic"] - 140, S * 1.6)) for f in cast],
  "chase": [dict(f=f, wait=cha[f]["wait"], dvx=cha[f]["dvx"], injury=cha[f]["injury"], fall=cha[f]["fall"],
                 img=crop("dennis-r_chase", cha[f]["pic"], S * 1.6)) for f in fly],
  "star": [dict(f=f, wait=stw[f]["wait"], dvx=18,  # thrown at dvx 17-19 (rudolf-r.txt opoints for oid 202)
                injury=stw[f]["injury"], fall=stw[f]["fall"],
                img=crop("rudolf-r_weapon", stw[f]["pic"], S * 2)) for f in star],
  "rudolf": crop("rudolf-r_0", rud[0]["pic"], S * 1.6),
  "foe": crop("davis-r_0", frames("davis")[0]["pic"], S * 1.6),
}
html = open("C:/LF2-Remastered/neon-plan/scratch-r7/chaser_template.html", encoding="utf8").read()
open(OUT, "w", encoding="utf8").write(html.replace("/*DATA*/null", json.dumps(data)))
print("wrote", OUT, sum(len(v) if isinstance(v, list) else 1 for v in data.values()), "sprites")
