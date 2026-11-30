"""For each owner note in a run: the asks in the BEFORE ticks before it (state, offered options, top choices, withheld
options with the rule), and tick by tick who held the keys (model / reflex / idle), the action, keys and HP.
  python note_context.py RUN_DIR [--before 120]"""
import json, sys, os
run = sys.argv[1]; before = int(sys.argv[sys.argv.index('--before') + 1]) if '--before' in sys.argv else 120
def rows(name):
    out = []
    for l in open(os.path.join(run, name), encoding='utf8'):
        try: out.append(json.loads(l))
        except Exception: pass
    return out
notes = rows('notes.jsonl'); ticks = [t for t in rows('ticks.jsonl') if t.get('me')]; asks = rows('judgements.jsonl')
m = json.load(open(os.path.join(run, 'manifest.json'), encoding='utf8'))
print(f"##### {os.path.basename(run)} {m['character']} v {m['vs']} ({m['loop']['outcome']})")
for n in notes:
    t0 = n['tick']; print(f"\n=== note at tick {t0}: {n['text']}")
    for a in asks:
        if not (t0 - before <= a['tick'] <= t0 + 5): continue
        st = a.get('state') or {}; me = st.get('me') or {}; th = (st.get('threats') or [{}])[0]
        ans = (a.get('answers') or {}).get('action') or next(iter((a.get('answers') or {}).values()), {}) or {}
        p = ans.get('probabilities') or {}
        top = ', '.join(f"{k} {v:.0%}" for k, v in sorted(p.items(), key=lambda x: -x[1])[:4])
        wh = '; '.join(f"{w['option']}({w['rule']})" for w in a.get('withheld') or [])
        print(f"  ask {a['tick']}: me {me.get('stance')} hp {me.get('hp')} mp {me.get('mp')} guard {me.get('guard_state')} {me.get('guard_meter')} | "
              f"{th.get('name')} {th.get('doing')} {th.get('move', '')} dist {th.get('distance')} | danger {json.dumps(st.get('danger'))[:120]}")
        print(f"     -> {ans.get('choice')} [{top}] latency {a.get('latencyMs')}  withheld: {wh[:240]}")
    prev = None
    for t in ticks:
        if not (t0 - before <= t['tick'] <= t0 + 5): continue
        key = (t.get('source'), t.get('action'), tuple(t.get('keys') or []), t['me'].get('doing'))
        if key == prev and t['tick'] % 10: continue
        prev = key
        it = [f"{i['name']}@{i['dx']}" for i in (t.get('energy') or []) + [x for x in (t.get('items') or []) if x.get('inFlight')]]
        print(f"   t{t['tick']} {t.get('source')}:{t.get('action')} keys {t.get('keys')} me {t['me'].get('doing')} f{t['me'].get('frame')} hp {t['me'].get('hp')} mp {t['me'].get('mp')} g{t['me'].get('guard')} | "
              f"foe {t['threats'][0].get('doing') if t.get('threats') else ''} dx {t['threats'][0].get('dx') if t.get('threats') else ''} | {' '.join(it)[:90]}"
              + (f" | reflex: {t['reflex'].get('reason','')[:70]}" if isinstance(t.get('reflex'), dict) else ''))
