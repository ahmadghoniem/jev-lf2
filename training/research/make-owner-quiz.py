"""python -I make-owner-quiz.py: owner-quiz.json and owner-quiz.html, the 40 quiz questions of
scratch-r7/cloud_reword_slice.py for the owner to answer himself (12-05: "quizzing me on those 40 questions ... see if
those questions are really that good").

The page shows the state as JSON (no `archetype`, removed from the state on 12-05), with the fields the checker's
verdicts depend on in bold, and the menu grouped (specials, attacks, holding ground, getting away, moving in), each group
folding open and shut and each move's text under its own toggle (the owner, 12-05: "so I can skim them fast"). After a
pick it shows every move's verdict with the checker's reason in plain words, the picks of loop-head and the cloud model
(low effort, and medium/high where re-asked), and the hand-check note on the questions the cloud model failed. The
reasons come from `build-probes-d9.mjs <build> --reasons <file>`; owner-quiz.json holds everything the page shows."""
import argparse
import json
import re
from collections import defaultdict, deque
from pathlib import Path

ROOT = Path("C:/LF2-Remastered")
LOCAL = ROOT / "neon-plan/scratch-r7/local-results"
parser = argparse.ArgumentParser()
parser.add_argument("--build", type=Path, default=ROOT / "neon-plan/data-t5")
parser.add_argument("--reasons", type=Path, default=LOCAL / "probe-reasons.json")
args = parser.parse_args()
all_rows = [json.loads(l) for f in ("clash-probes.jsonl", "multifact-probes.jsonl")
            for l in open(args.build / f, encoding="utf8") if l.strip()]


def mechanic(row):
    state = row["state"]
    threat = (state.get("threats") or [{}])[0]
    danger = " ".join(d.get("what", "") for d in state.get("danger", []))
    if "force field" in danger or threat.get("move") in ("force field", "casts a force field"):
        return "enemy field"
    if row["id"].endswith("field_counters"):
        return "own field"
    if row["id"].endswith("fire_run") or threat.get("move") in ("charges forward on fire", "fire run"):
        return "fire run"
    if "piercing" in danger:
        return "piercing ball"
    if "ball-breaker" in danger:
        return "ball-breaker"
    if row["id"].endswith("freeze_convertible") or threat.get("name") == "Freeze":
        return "ice"
    return "other threat"


buckets = defaultdict(deque)
seen = set()
for row in all_rows:
    state = row["state"]
    threat = (state.get("threats") or [{}])[0]
    danger = tuple(d.get("what") for d in state.get("danger", []))
    signature = (mechanic(row), state["me"].get("name"), threat.get("name"), threat.get("doing"),
                 threat.get("move"), danger, round(threat.get("distance", 0) / 50))
    if signature in seen:
        continue
    seen.add(signature)
    buckets[mechanic(row)].append(row)
rows = []
chosen = defaultdict(int)
while len(rows) < 40 and any(buckets.values()):
    for name, bucket in buckets.items():
        if name == "enemy field" and chosen[name] >= 8:
            bucket.clear()
        if bucket and len(rows) < 40:
            rows.append(bucket.popleft())
            chosen[name] += 1
if len(rows) < 40:
    raise RuntimeError(f"Only {len(rows)} distinct quiz situations are available")
old_build = args.build.resolve() == (ROOT / "neon-plan/data-t5").resolve()
student = {r["id"]: r for r in json.load(open(LOCAL / "cheap-check-loop-head-s100.json"))} if old_build else {}
reasons = json.loads(args.reasons.read_text(encoding="utf8"))


def load(name):
    p = LOCAL / name
    return {x["id"]: x for x in json.loads(p.read_text(encoding="utf8"))} if p.exists() else {}


cloud, effort = (load("cloud-reword-slice.json"), load("cloud-effort-failures.json")) if old_build else ({}, {})

# The checker's reason codes (build-probes-d9.mjs `judge` and the functions it calls) in plain words.
SAY = {
    "attack_does_not_intercept_before_contact": "doesn't stop the threat before it reaches you",
    "burned_or_frozen": "takes you into the fire or ice: you get burned or frozen",
    "caught_before_roll": "the hit lands before the roll's safe frames start",
    "caught_before_utility_effect": "the hit lands before the move takes effect",
    "caught_in_jump_crouch": "the hit lands in the crouch before the jump leaves the ground",
    "dizzied": "you get hit and dizzied", "hit": "you get hit", "knocked_down": "you get knocked down",
    "fighter_hit": "you get hit before your attack lands",
    "illegal_action": "can't be done from your pose now",
    "incoming_continues": "your attack meets the incoming one, but it keeps coming",
    "melee_into_static_danger": "walks you into the field or flame between you and the enemy",
    "moving_into_incoming_threat": "moves you into the incoming threat",
    "run_destroys_counter": "the fire run destroys your attack and keeps coming",
    "running_track_intersects": "the run's path crosses the threat",
    "static_stops_attack": "the field or flame in between stops your attack",
    "field_shot_policy": "the owner rules out shooting into the field's lane, including while it forms",
    "static_action_path_unavailable": "the checker has not traced this path around the field or flame",
    "transform_above_hp_gate": "your HP is too high for this move",
    "unaffordable": "not enough MP",
    "block_breaks": "the block takes the hit and breaks (counts as a pass)",
    "block_holds": "the block holds",
    "hit_ends_fire_run": "hits Firen first and ends the fire run",
    "incoming_stopped_or_returned": "stops or sends back the incoming attack",
    "invulnerable_roll": "you're invulnerable in the roll when it arrives",
    "running_track_clear": "the run's path stays clear of the threat",
    "unaffected_by_facts": "nothing in this situation rules it out",
    "arrival_past_block_window": "the threat arrives after a fresh block ends; not settled",
    "attack_track_unavailable": "the checker can't simulate this move's path",
    "defend_does_not_track_threat": "the checker can't prove the block faces the threat",
    "fresh_block_not_proven": "the checker can't prove a fresh block is up in time",
    "jump_after_crouch": "you're airborne before contact; the landing isn't simulated",
    "multi_hit_fire_run_after_block": "the block takes the first hit; the fire run's later hits aren't settled",
    "out_of_range_attack_path": "the enemy is out of range and the walk-in isn't simulated",
    "partial_homing_or_whirlwind_track": "the homing or whirlwind path is only partly simulated",
    "run_start_from_current_pose": "a run from this pose isn't simulated",
    "swing_track_incomplete": "the swing's path isn't fully known",
    "utility_effect": "a utility move; its effect isn't graded",
    "same_tick_object_order": "both projectiles meet on the arrival tick; slot order isn't settled before spawn",
    "free_defence_costs_hp": "a free block takes chip HP while the cast saves it",
    "free_defence_guard_risk": "a free block risks guard on known follow-ups",
    "free_defence_no_mp_gain": "refill up to contact leaves no extra MP for the free defence",
    "paid_cancel_unproven_waste": "paid cancel vs free defence isn't proven strictly wasteful",
}
# State fields each reason depends on, bolded on the page. `danger.*` is every incoming thing, all its fields.
THREAT = ["danger.*", "threats.0.distance", "threats.0.doing", "threats.0.move", "threats.0.takes_effect_in",
          "threats.0.line", "threats.0.line_gap", "threats.0.steers", "me.keys_in_ticks"]
GUARD = ["me.guard_meter", "me.guard_state", "me.stance", "me.pose_ticks_left"]
FIELDS = {"unaffordable": ["me.mp"], "transform_above_hp_gate": ["me.hp"], "block_breaks": GUARD, "block_holds": GUARD,
          "arrival_past_block_window": [*GUARD, "me.keys_in_ticks"], "fresh_block_not_proven": [*GUARD, "me.keys_in_ticks"],
          "illegal_action": ["me.stance", "me.pose_ticks_left", "me.keys_in_ticks"],
          "caught_in_jump_crouch": ["me.pose_ticks_left", "me.keys_in_ticks"], "unaffected_by_facts": []}

# Hand check of every question the cloud model failed at low effort (12-05), against the reasons above.
HAND = {
    "2026-10-30T21-20-45/682": "Key holds: by the engine Firen's ball reaches you at tick 11, before your arrow can meet it (the arrow "
        "leaves 8 ticks after the keys). Question gap: the ball hasn't left Firen's hand, so the state says nothing is flying "
        "and shows no arrival time; only 'takes effect in 0' hints at it.",
    "2026-11-25T23-42-18/279": "Key holds, same case as the other Henry-vs-Firen question: the ball hits at tick 8, before the arrow "
        "can meet it, and the state doesn't show the ball yet.",
    "2026-10-30T21-25-49/135": "Key looks wrong for close_distance. It stops about 150 from John, but the checker fails every walk-in "
        "toward a field (melee_into_static_danger, F3) without checking where you stop. special_flame also walks in first, to "
        "about 173, and passes. One of the two verdicts is wrong; the checker needs the stop distance.",
    "2026-11-01T21-06-59/794/fire_run": "Key holds: engine rule R4, the fire run destroys a normal arrow and keeps coming. "
        "blastpush (a ball-breaker) ends the run first.",
    "2026-11-04T10-37-39/1/melee_against_strong_ball": "Key holds by the engine: the ball-breaker lands at tick 5, before the teleport's "
        "vanish begins. Question gap: the teleport's menu text never says when the vanish starts, so no model can know.",
    "2026-11-04T10-37-39/1403/melee_against_strong_ball": "Same as the other Woody question: the key holds, but the teleport text "
        "doesn't give its startup.",
    "2026-11-12T12-26-27/896": "Key holds: you're still in the block pose (13 ticks left) and the sword lands at tick 5, so a jump "
        "starts too late; staying in the block takes the hit.",
}

GROUPS = [("Specials", lambda k: k.startswith("special_")),
          ("Attacks", lambda k: k in ("punch", "shoot", "jump_attack", "dash_attack", "run_attack")),
          ("Hold ground", lambda k: k in ("defend", "wait")),
          ("Get away", lambda k: k in ("roll_away", "run_out") or k.startswith(("jump_", "land_"))),
          ("Move in", lambda k: k in ("close_distance", "close_in", "run_in", "line_up")),
          ("Other", lambda k: True)]


def strip(state):
    s = json.loads(json.dumps(state))
    (s.get("me") or {}).pop("archetype", None)
    return s


def picks(c):
    return {k: {"pick": v.get("pick"), "why": v.get("tail") or v.get("text", "")[-600:]} for k, v in c.items() if isinstance(v, dict) and "pick" in v}


qs = []
for r in rows:
    q, rid = r["questions"]["action"], r["id"]
    why = reasons[rid]
    bold = sorted({f for v in why.values() if v["value"] != "ungraded"
                   for f in FIELDS.get(v["reason"], THREAT if v["reason"] in SAY else [])})
    groups = []
    left = list(q["options"])
    for name, test in GROUPS:
        keys = [k for k in left if test(k)]
        left = [k for k in left if k not in keys]
        if keys:
            groups.append({"name": name, "options": keys})
    FREE_LABEL = {
        "block_holds": "block holds",
        "block_thrown": "reflex block holds",
        "lane_dodge": "reflex steps off the line",
        "invulnerable_roll": "roll clears it",
        "running_track_clear": "run out clears it",
    }
    e = effort.get(rid, {})
    row_wasteful = set(r.get("wasteful") or [])
    verdicts = {}
    for k, v in why.items():
        is_wasteful = bool(v.get("wasteful") or (k in row_wasteful and v["value"] == "pass"))
        detail = {"value": "wasteful" if is_wasteful else v["value"],
                  "why": SAY.get(v["reason"], v["reason"].replace("_", " ")),
                  **({"tick": v["tick"]} if "tick" in v else {})}
        meeting = v.get("meeting") or {}
        if meeting:
            detail["meeting"] = meeting
            detail["why"] += f"; your attack {meeting.get('ours', 'unknown')}, the incoming attack {meeting.get('theirs', 'unknown')}"
        free_defs = v.get("free_defence") or []
        if is_wasteful:
            detail["tier"] = "works but wasteful"
            if free_defs:
                detail["free_defence"] = free_defs
                detail["why"] += "; free defence available (" + ", ".join(FREE_LABEL.get(f, f.replace("_", " ")) for f in free_defs) + ")"
        elif v["value"] == "pass" and meeting.get("theirs") in ("sent_back", "turned_sent_back", "sent_back_homes"):
            detail["tier"] = "returns the incoming attack"
        elif v["value"] == "pass" and meeting.get("ours") == "goes_on" and meeting.get("theirs") == "stops":
            detail["tier"] = "goes through and keeps flying"
        elif v["reason"] in ("block_holds", "invulnerable_roll", "running_track_clear"):
            detail["tier"] = "free defence"
        verdicts[k] = detail
    qs.append({"id": rid, "kind": r.get("kind"), "state": strip(r["state"]), "bold": bold,
               "instructions": q["instructions"], "options": q["options"], "groups": groups,
               "verdicts": verdicts,
               "student": student.get(rid, {}).get("pred"),
               "cloud": {f"low, {k}": v for k, v in picks(cloud.get(rid, {})).items()}
               | {f"{lvl}, {k}": v for lvl in ("medium", "high") for k, v in picks(e.get(lvl, {})).items()},
               "hand": HAND.get(rid) if old_build else None})

here = Path(__file__).parent
(here / "owner-quiz.json").write_text(json.dumps(qs, indent=1, ensure_ascii=False), encoding="utf8")

page = """<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Your turn: the 40 quiz questions</title><style>
:root{color-scheme:dark;--bg:#10151e;--panel:#192230;--line:#334254;--muted:#aab9c9;--ink:#eff5fa;--accent:#8cddcb;--bad:#ff8a80;--warn:#ffcc85;--waste:#d3a4ff;--good:#9be29b}
body{background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,sans-serif;margin:0}main{max-width:1180px;margin:auto;padding:22px 20px 60px}
h1{font-size:24px;margin:0 0 4px}p{color:var(--muted);margin:6px 0}.card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:14px 16px;margin:12px 0}
.cols{display:grid;grid-template-columns:minmax(300px,5fr) 7fr;gap:14px;align-items:start}@media(max-width:860px){.cols{grid-template-columns:1fr}}
pre.state{margin:0;font:13px/1.45 ui-monospace,Consolas,monospace;white-space:pre-wrap;color:var(--muted)}pre.state b{color:var(--ink);background:#2b3a4f;border-radius:3px;padding:0 2px}
.state .k{color:#9fb3c8}.grp{border:1px solid var(--line);border-radius:9px;margin:8px 0;background:#162030}.grp>summary{cursor:pointer;padding:7px 10px;font-weight:600;list-style:none}
.grp>summary::before{content:'\\25B8  ';color:var(--accent)}.grp[open]>summary::before{content:'\\25BE  '}.grp .cnt{color:var(--muted);font-weight:400;font-size:13px}
.opt{border-top:1px solid #26334a;padding:6px 10px}.opt .row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.pick{background:#1f2a3a;border:1px solid #3c4b5e;color:var(--accent);border-radius:7px;padding:4px 10px;font:600 14px ui-monospace,Consolas,monospace;cursor:pointer}
.pick:hover{border-color:var(--accent)}.opt.mine .pick{outline:2px solid var(--accent)}.opt.fail .pick{border-color:var(--bad)}.opt.pass .pick{border-color:var(--good)}.opt.wasteful .pick{border-color:var(--waste)}.opt.ungraded .pick{border-color:var(--warn)}
.tag{font-size:12px;padding:1px 6px;border-radius:5px;background:#2a3648}.tag.fail{color:var(--bad)}.tag.pass{color:var(--good)}.tag.wasteful{color:var(--waste)}.tag.ungraded{color:var(--warn)}
.who{font-size:12px;color:var(--accent)}.reason{font-size:13px;color:var(--muted);margin:3px 0 0 2px}.reason.fail{color:#f3b3ad}.reason.wasteful{color:#dfc2ff}
details.txt>summary{cursor:pointer;font-size:12px;color:var(--muted);list-style:none;display:inline}details.txt>summary::before{content:'text \\25B8'}details.txt[open]>summary::before{content:'text \\25BE'}
details.txt div{font-size:13px;color:var(--muted);margin:4px 0 2px}
.nav{display:flex;gap:8px;align-items:center;flex-wrap:wrap}button.n{background:#222f40;border:1px solid #49596b;color:var(--ink);border-radius:7px;padding:6px 11px;font:inherit;cursor:pointer}
textarea{width:100%;min-height:54px;background:#0d1219;color:var(--ink);border:1px solid var(--line);border-radius:8px;padding:8px;font:inherit;box-sizing:border-box}
.reveal{display:none}.why{font-size:13px;color:var(--muted);white-space:pre-wrap;margin:2px 0 8px 12px}.hand{border-left:3px solid var(--warn);padding:4px 10px;margin:8px 0;color:var(--ink)}
</style></head><body><main>
<h1>Your turn: the 40 quiz questions</h1>
<p>Pick the move you'd make. <b>Bold</b> state fields are the ones the checker's verdicts depend on. Groups fold open and shut (remembered); each move's text is under its <i>text</i> toggle.
After you pick, every move shows the checker's verdict (<span style="color:var(--bad)">fails</span>, <span style="color:var(--waste)">works but wasteful</span>, <span style="color:var(--warn)">can't grade</span>, left out of the score, or <span style="color:var(--good)">passes</span>) and why, in ticks from now (30 a second).
If a verdict looks wrong, tick the box and say why, then <b>Copy my answers</b> and paste them to me.</p>
<div class="nav"><button class="n" id="prev">Previous</button><span id="pos"></span><button class="n" id="next">Next</button>
<button class="n" id="openall">Open all groups</button><button class="n" id="closeall">Close all groups</button><button class="n" id="texts">Show all texts</button>
<span id="score" style="margin-left:auto;color:var(--muted)"></span><button class="n" id="copy">Copy my answers</button></div>
<div class="cols"><div class="card"><span class="tag" id="kind"></span><pre class="state" id="state" style="margin-top:8px"></pre></div>
<div><div class="card"><p id="instr" style="margin-top:0"></p><div id="opts"></div></div>
<div class="card reveal" id="reveal"><div id="hand"></div><div id="picks"></div>
<label><input type="checkbox" id="flag"> The checker's verdict here looks wrong to me</label><textarea id="note" placeholder="Why (optional)"></textarea></div></div></div>
</main><script>
const Q=__DATA__; const KEY='owner-quiz-round8', GK='owner-quiz-groups'; const A=JSON.parse(localStorage.getItem(KEY)||'{}');
const G=JSON.parse(localStorage.getItem(GK)||'{}'); let i=0, allTexts=false;
const $=id=>document.getElementById(id); const save=()=>localStorage.setItem(KEY,JSON.stringify(A));
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e};
const word={fail:'fails',wasteful:'works but wasteful',ungraded:"can't grade",pass:'passes'};
const vOf=(q,k)=>q.verdicts[k]||{value:'pass',why:''};
function isBold(q,path){return q.bold.some(b=>b===path||(b.endsWith('.*')&&path.startsWith(b.slice(0,-1))))}
function tree(q,v,path,ind,pre){
  if(v&&typeof v==='object'){const arr=Array.isArray(v);pre.append(arr?'[':'{');const ks=Object.keys(v);
    ks.forEach((k,j)=>{pre.append('\\n'+'  '.repeat(ind+1));const p=path?path+'.'+k:k;
      if(!arr){const kk=el('span','k',JSON.stringify(k)+': ');pre.append(kk)}
      if(v[k]&&typeof v[k]==='object')tree(q,v[k],p,ind+1,pre);
      else{const t=JSON.stringify(v[k]);if(isBold(q,p)){const b=el('b',null,t);pre.append(b)}else pre.append(t)}
      if(j<ks.length-1)pre.append(',')});
    pre.append('\\n'+'  '.repeat(ind)+(arr?']':'}'))}
}
function render(){const q=Q[i],a=A[q.id]||{};$('pos').textContent=(i+1)+' / '+Q.length;$('kind').textContent=q.kind||'';
  const pre=$('state');pre.textContent='';tree(q,q.state,'',0,pre);$('instr').textContent=q.instructions;
  const box=$('opts');box.innerHTML='';
  for(const g of q.groups){const d=el('details','grp');d.open=G[g.name]!==false;
    const s=el('summary',null,g.name+' ');s.append(el('span','cnt','('+g.options.length+')'));d.append(s);
    d.ontoggle=()=>{G[g.name]=d.open;localStorage.setItem(GK,JSON.stringify(G))};
    for(const k of g.options){const v=vOf(q,k),o=el('div','opt'),row=el('div','row');
      const b=el('button','pick',k);b.onclick=()=>{A[q.id]={...(A[q.id]||{}),pick:k};save();render()};row.append(b);
      if(a.pick){o.classList.add(v.value);if(k===a.pick)o.classList.add('mine');row.append(el('span','tag '+v.value,word[v.value]));
        if(k===a.pick)row.append(el('span','who','you'));if(k===q.student)row.append(el('span','who','our model'));
        for(const [w,c] of Object.entries(q.cloud))if(c.pick===k)row.append(el('span','who','cloud '+w))}
      const t=el('details','txt');t.open=allTexts;t.append(el('summary'));t.append(el('div',null,q.options[k]));row.append(t);o.append(row);
      if(a.pick&&v.why)o.append(el('div','reason '+v.value,(v.tier?v.tier+': ':'')+v.why+(v.tick!=null?' (tick '+v.tick+')':'')+'.'));
      d.append(o)}
    box.append(d)}
  $('reveal').style.display=a.pick?'block':'none';
  if(a.pick){const h=$('hand');h.innerHTML='';if(q.hand)h.append(el('div','hand','Hand check: '+q.hand));
    const p=$('picks');p.innerHTML='';const line=(who,k,why)=>{const d=el('div');d.style.margin='4px 0';d.append(el('b',null,who+': '));
      d.append(k?(k+' ('+word[vOf(q,k).value]+')'):'no answer');p.append(d);if(why)p.append(el('div','why',why))};
    line('You',a.pick);line('Our model (loop-head)',q.student);for(const [w,c] of Object.entries(q.cloud))line('Cloud, '+w+' wording',c.pick,c.why)}
  $('flag').checked=!!a.flag;$('note').value=a.note||'';score()}
function score(){const done=Q.filter(q=>A[q.id]?.pick);const f=done.filter(q=>vOf(q,A[q.id].pick).value==='fail').length;
  const w=done.filter(q=>vOf(q,A[q.id].pick).value==='wasteful').length;
  $('score').textContent=done.length+' answered, '+f+' fail, '+w+' wasteful, '+done.filter(q=>A[q.id].flag).length+' flagged'}
const setAll=open=>{for(const q of Q)for(const g of q.groups)G[g.name]=open;localStorage.setItem(GK,JSON.stringify(G));render()};
$('openall').onclick=()=>setAll(true);$('closeall').onclick=()=>setAll(false);
$('texts').onclick=()=>{allTexts=!allTexts;$('texts').textContent=allTexts?'Hide all texts':'Show all texts';render()};
$('flag').onchange=()=>{const q=Q[i];A[q.id]={...(A[q.id]||{}),flag:$('flag').checked};save();score()};
$('note').oninput=()=>{const q=Q[i];A[q.id]={...(A[q.id]||{}),note:$('note').value};save()};
$('prev').onclick=()=>{i=Math.max(0,i-1);render();scrollTo(0,0)};$('next').onclick=()=>{i=Math.min(Q.length-1,i+1);render();scrollTo(0,0)};
$('copy').onclick=()=>{navigator.clipboard.writeText(JSON.stringify(A,null,1));$('copy').textContent='Copied'};render();
</script></body></html>"""
out = here / "owner-quiz.html"
out.write_text(page.replace("__DATA__", json.dumps(qs, ensure_ascii=False).replace("</", "<\\/")), encoding="utf8")
print(out, len(qs), "questions;", sum(bool(q["cloud"]) for q in qs), "with cloud picks;", len(effort), "re-asked at medium/high")
