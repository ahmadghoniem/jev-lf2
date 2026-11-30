"""The neck hold's timer, worked out from the game code and each fighter's catching frames (no game logs).

px.js: the catch sets the catcher's timer to 300 (`t.Je[s].i3=300`); every tick ALJM takes the current catching frame's
`decrease` off it (`0<h.nn&&(e.Je[t].i3-=h.nn),h.nn<0&&(e.Je[t].i3+=h.nn,e.Je[t].i3<0)&&(...release...)`), and only on
a frame with a negative decrease (121, the idle grip) does a timer under 0 end the hold. Attack (no direction) on 121
starts the punch (aaction 122, then 123 by `next`); direction + Attack throws (taction 232). Ticks per frame: a frame
entered by `next` lasts wait+1 ticks, one entered by an action lasts wait ticks (q3 `this.waiting++`, then
`this.waiting>this.e0.f[this.Ts].wait`); the punch frame 122 is entered by the action, 123 by `next`.

For 0-3 extra ticks on 121 before each punch: punches before the hold ends, the most punches after which a throw is
still possible, and the most damage (punches x the punch's injury, or k punches and the throw's throwinjury).
python -I hold_timer.py
"""
import re
DATA = r"C:/LF2-Remastered/LF2-Remastered(The Game)/resources/app/_res_data"
def frames(name):
    t = open(f"{DATA}/{name}-r.txt", encoding="latin1").read(); out = {}
    for m in re.finditer(r"<f (\d+) \S*(.*?)f>", t, re.S):
        b = m.group(2); g = lambda k: int((re.search(rf"\b{k} (-?\d+)", b) or [0, 0])[1])
        out[int(m.group(1))] = dict(wait=g("wait"), dec=int((re.search(r"decrease (-?\d+)", b) or [0, 0])[1]),
                                    injury=int((re.search(r"<c [^>]*?injury (\d+)", b) or [0, 0])[1]),
                                    throw=int((re.search(r"throwinjury (\d+)", b) or [0, 0])[1]))
    return out
for who in ["davis", "deep", "john", "henry", "rudolf", "louis", "firen", "freeze", "dennis", "woody"]:
    f = frames(who)
    if not all(k in f for k in (120, 121, 122, 123)): print(who, "no catching frames"); continue
    catch = f[120]["wait"] * f[120]["dec"]                       # 120 entered by the catch (an action): wait ticks
    punch = f[122]["wait"] * f[122]["dec"] + (f[123]["wait"] + 1) * f[123]["dec"]
    idle = -f[121]["dec"]
    hit = f[123]["injury"]
    throw = max(v["throw"] for k, v in f.items() if 230 <= k <= 235)
    res = []
    for extra in range(4):
        t, n, throws = 300 - catch, 0, []
        while True:
            t -= idle * (1 + extra)                               # ticks on 121; the last one starts the punch
            if t < 0: break                                       # released on 121
            throws.append(n)                                      # direction + Attack here throws instead
            t -= punch; n += 1
        best = max([n * hit] + [k * hit + throw for k in throws])
        res.append(f"+{extra}/punch: {n} punches, throw possible after up to {max(throws)}, most {best}")
    print(f"{who:7s} punch {hit}, throw {throw}; catch -{catch}, punch -{punch} over {f[122]['wait'] + f[123]['wait'] + 1} ticks,"
          f" grip -{idle}/tick | " + "; ".join(res))
