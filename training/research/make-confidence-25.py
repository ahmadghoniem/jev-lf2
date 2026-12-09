"""python -I make-confidence-25.py: confidence-25.html, an interactive review of loop-head's answers in the 25 games of
12-05: the full state, every offered move with its probability, and the specials the menu withheld (the owner, 12-05:
"i'd like to see all the moves ... if it's given like 1% chance, I will be able to spot that there is a mistake").
Keeps up to PER_GROUP examples per kind of move, spread evenly from least to most confident, so the page stays small."""
import collections
import json
import re
import statistics
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RUNS = ROOT / "jev-harness" / "runs"
OUT = Path(__file__).with_name("confidence-25.html")
PER_GROUP = 150


def kind(choice):
    if choice.startswith("special_"):
        return "special"
    if choice in ("shoot", "punch", "dash_attack", "run_attack", "rush_attack", "jump_attack"):
        return "attack"
    if choice in ("stay_down", "flip_up"):
        return "fall"
    if choice in ("punch_held", "throw_forward", "throw_backward", "turn_into_held", "hold_grip"):
        return "hold"
    return "other"


def read(path):
    with path.open(encoding="utf-8-sig") as file:
        return [json.loads(line) for line in file if line.strip()]


games = [row for row in read(RUNS / "paired-t5-loop.jsonl") if row.get("run") and row.get("status") == 0]
examples = []
reasons = collections.Counter()
reason_asks = collections.Counter()
counts = collections.Counter()
for game in games:
    directory = RUNS / game["run"]
    schemas = {}
    for row in read(directory / "judgements.jsonl"):
        counts["questions"] += 1
        withheld = [w for w in row.get("withheld", []) if w.get("option", "").startswith("special_")]
        reasons.update(w.get("rule", "unknown") for w in withheld)
        reason_asks.update(set(w.get("rule", "unknown") for w in withheld))
        if withheld:
            counts["withheld_asks"] += 1
        answer = (row.get("answers") or {}).get("action") or {}
        probabilities = answer.get("probabilities") or {}
        if not answer.get("choice") or not probabilities:
            continue
        schema_id = row["schema"]
        if schema_id not in schemas:
            schemas[schema_id] = json.loads((directory / f"schema-{schema_id}.json").read_text(encoding="utf8"))
        question = {**schemas[schema_id]["action"], **((row.get("questions") or {}).get("action") or {})}
        options = question.get("criteria") or {}
        if set(options) != set(probabilities):
            raise ValueError(f"menu and probabilities differ in {game['run']}/{row['tick']}")
        state = row.get("state") or {}
        mp_match = re.match(r"(\d+)", str((state.get("me") or {}).get("mp", "")))
        mp = int(mp_match.group(1)) if mp_match else None
        menu = []
        unaffordable = 0
        for name, probability in sorted(probabilities.items(), key=lambda item: -item[1]):
            text = options[name]
            cost_match = re.search(r"MP cost (\d+)", text)
            short = bool(cost_match and mp is not None and int(cost_match.group(1)) > mp)
            if short:
                unaffordable += 1
            menu.append({"name": name, "probability": probability, "text": text, "unaffordable": short})
        counts["unaffordable_offered"] += bool(unaffordable)
        names = set(probabilities)
        counts["fall"] += {"stay_down", "flip_up"} <= names
        counts["hold"] += "punch_held" in names or "throw_forward" in names
        examples.append({"game": game["run"], "fighter": game["fighter"], "foe": game["vs"],
                         "tick": row["tick"], "state": state, "menu": menu, "withheld": withheld,
                         "choice": answer["choice"], "confidence": answer.get("confidence"),
                         "instructions": question.get("instructions", "")})

by_kind = collections.defaultdict(list)
for row in examples:
    by_kind[kind(row["choice"])].append(row)
kinds = {k: {"n": len(v), "median": statistics.median(r["confidence"] for r in v)} for k, v in by_kind.items()}
shown = []
for rows in by_kind.values():
    rows.sort(key=lambda r: r["confidence"])
    step = max(1, len(rows) / PER_GROUP)
    shown += [rows[int(i * step)] for i in range(min(PER_GROUP, len(rows)))]
shown.sort(key=lambda r: (r["game"], r["tick"]))
data = json.dumps(shown, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
stats = json.dumps({"questions": counts["questions"], "answers": len(examples),
                    "median": statistics.median(row["confidence"] for row in examples),
                    "withheld_asks": counts["withheld_asks"], "reasons": reasons,
                    "reason_asks": reason_asks, "fall": counts["fall"], "hold": counts["hold"],
                    "unaffordable_offered": counts["unaffordable_offered"], "kinds": kinds,
                    "shown": len(shown)})
page = """<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Game decisions and confidence</title>
<style>
:root{color-scheme:dark;--bg:#10151e;--panel:#192230;--line:#334254;--muted:#aab9c9;--ink:#eff5fa;--accent:#8cddcb;--warn:#ffcc85}
*{box-sizing:border-box}body{background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,sans-serif;margin:0}
main{max-width:1250px;margin:auto;padding:36px 24px 70px}h1{font-size:clamp(28px,4vw,42px);letter-spacing:-.035em;margin:0}
h2{font-size:19px;margin:0 0 12px}p{color:var(--muted)}.lead{max-width:850px;margin:8px 0 24px}
.summary{display:flex;gap:26px;flex-wrap:wrap;padding:17px 0;border-block:1px solid var(--line);color:var(--muted)}
.summary strong{display:block;color:var(--ink);font-size:21px}.layout{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.1fr);gap:18px}
.card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:20px;min-width:0}
.controls{display:flex;gap:12px;align-items:end;flex-wrap:wrap;margin:28px 0 18px}
label{display:grid;gap:5px;color:var(--muted);font-size:13px}select,input[type=number],button{background:#222f40;border:1px solid #49596b;color:var(--ink);border-radius:7px;padding:8px 10px;font:inherit}
button{cursor:pointer}button:hover{border-color:var(--accent)}input[type=range]{width:100%;accent-color:var(--accent)}
.slider{flex:1;min-width:230px}.tag{color:var(--accent);font-size:13px;font-weight:650}.muted{color:var(--muted)}pre{white-space:pre-wrap;overflow-wrap:anywhere;margin:0;font:13px/1.5 ui-monospace,monospace}
.move{border-top:1px solid var(--line);padding:11px 0}.move:first-child{border-top:0}.line{display:flex;justify-content:space-between;gap:12px;font-weight:650;overflow-wrap:anywhere}
.prob{color:var(--accent);font-variant-numeric:tabular-nums;white-space:nowrap}.move p{font-size:13px;margin:4px 0;color:var(--muted)}
.badge{display:inline-block;color:var(--warn);font-size:12px;margin-left:8px}.withheld{margin-top:22px}.notice{margin-top:22px}
@media(max-width:760px){main{padding:24px 16px}.layout{grid-template-columns:1fr}}
</style></head><body><main>
<div class="tag">25 recorded games · loop-head step 100</div>
<h1>Game decisions and confidence</h1>
<p class="lead">Inspect the state, the complete menu and the model's probabilities for each recorded answer. Confidence is the probability assigned to its top pick.</p>
<div class="summary" id="summary"></div>
<div class="controls">
<label>Move group<select id="group"><option value="all">All answers</option><option value="special">Specials</option><option value="attack">Basic attacks and shots</option><option value="fall">Fall choices</option><option value="hold">Hold choices</option><option value="other">Other moves</option></select></label>
<label>Sort<select id="sort"><option value="recorded">Recorded order</option><option value="low">Lowest confidence first</option><option value="high">Highest confidence first</option></select></label>
<div class="slider"><label for="slider">Example <span id="position"></span></label><input id="slider" type="range" min="1" value="1"></div>
<button id="prev" type="button">Previous</button><button id="next" type="button">Next</button>
</div>
<p id="example-heading"></p><p id="instructions" class="muted"></p>
<div class="layout"><section class="card"><h2>Full state</h2><pre id="state"></pre></section>
<section class="card"><h2>Every offered move</h2><div id="menu"></div><div class="withheld"><h2>Withheld specials</h2><div id="withheld"></div></div></section></div>
<section class="card notice"><h2>Specials in the recorded menus</h2><div id="visibility"></div></section>
</main><script>
const examples=__DATA__, stats=__STATS__;
const $=id=>document.getElementById(id);
const percent=n=>(n*100).toFixed(1)+'%';
const el=(tag,text,cls)=>{const node=document.createElement(tag);node.textContent=text;if(cls)node.className=cls;return node};
function group(row){const a=row.choice;if(a.startsWith('special_'))return 'special';if(['shoot','punch','dash_attack','run_attack','rush_attack','jump_attack'].includes(a))return 'attack';if(['stay_down','flip_up'].includes(a))return 'fall';if(['punch_held','throw_forward','throw_backward','turn_into_held','hold_grip'].includes(a))return 'hold';return 'other'}
const kindNames={special:'Specials',attack:'Basic attacks and shots',fall:'Fall choices',hold:'Hold choices',other:'Other moves'};
$('summary').innerHTML='<div><strong>'+stats.answers.toLocaleString()+'</strong>answered questions ('+stats.shown+' shown, spread from least to most confident)</div><div><strong>'+percent(stats.median)+'</strong>median confidence</div><div><strong>'+stats.withheld_asks.toLocaleString()+'</strong>questions with a logged withheld special</div>'
  +Object.entries(stats.kinds).map(([k,v])=>'<div><strong>'+percent(v.median)+'</strong>'+kindNames[k]+' median ('+v.n.toLocaleString()+')</div>').join('');
const explanations={targetDown:'Target-down filter',needs:'Missing required state',offScreen:'Enemy off screen',executor:'Executor has no plan',cannotStart:'Cannot start',turnedInto:'Transformed state'};
const visibility=$('visibility');
visibility.append(el('p','The log records individual withheld specials and their reasons. An ask can have more than one withheld special or reason.'));
for(const [reason,n] of Object.entries(stats.reasons).sort((a,b)=>b[1]-a[1])) visibility.append(el('p',(explanations[reason]||reason)+': '+n.toLocaleString()+' special omissions across '+stats.reason_asks[reason].toLocaleString()+' questions.'));
visibility.append(el('p','Unaffordable specials were offered on '+stats.unaffordable_offered.toLocaleString()+' answered questions. The fall menu had '+stats.fall+' answered questions and the hold menu had '+stats.hold+'. Those restricted menus do not list every omitted special in the withheld log.'));
visibility.append(el('p','A fall question offers the fall choices, and a neck-hold question offers hold and available follow-up actions. The executor can also withhold an action it cannot plan. The logs do not record a separate cooldown reason for these specials.'));
visibility.append(el('p','These counts describe the harness used in these games. Current filtering may differ. A listed omission has no model probability because it was not offered.'));
let filtered=[];
function rebuild(){filtered=examples.filter(row=>$('group').value==='all'||group(row)===$('group').value);if($('sort').value==='low')filtered.sort((a,b)=>a.confidence-b.confidence);if($('sort').value==='high')filtered.sort((a,b)=>b.confidence-a.confidence);$('slider').max=filtered.length;$('slider').value=1;render()}
function render(){const i=Number($('slider').value)-1,row=filtered[i];if(!row)return;$('position').textContent=(i+1).toLocaleString()+' / '+filtered.length.toLocaleString();
$('example-heading').textContent=row.fighter+' vs '+row.foe+' · '+row.game+' · tick '+row.tick+' · '+row.choice+' · confidence '+percent(row.confidence);
$('instructions').textContent=row.instructions;$('state').textContent=JSON.stringify(row.state,null,2);
const menu=$('menu');menu.replaceChildren();for(const move of row.menu){const box=el('div','', 'move'),line=el('div','', 'line'),name=el('span',move.name),prob=el('span',percent(move.probability),'prob');if(move.name===row.choice)name.append(el('span','CHOSEN','badge'));if(move.unaffordable)name.append(el('span','UNAFFORDABLE','badge'));line.append(name,prob);box.append(line,el('p',move.text));menu.append(box)}
const hidden=$('withheld');hidden.replaceChildren();if(!row.withheld.length)hidden.append(el('p','No special omission was recorded for this question.','muted'));for(const w of row.withheld)hidden.append(el('p',w.option+' — '+w.rule+' · '+w.because))}
$('group').addEventListener('change',rebuild);$('sort').addEventListener('change',rebuild);$('slider').addEventListener('input',render);
$('prev').onclick=()=>{$('slider').value=Math.max(1,Number($('slider').value)-1);render()};$('next').onclick=()=>{$('slider').value=Math.min(filtered.length,Number($('slider').value)+1);render()};rebuild();
</script></body></html>"""
OUT.write_text(page.replace("__DATA__", data).replace("__STATS__", stats), encoding="utf8")
print(OUT, len(examples), "answers", dict(counts), dict(reasons), dict(reason_asks))
