// Per-category check for Neon round 6 menu-text cuts over the 25 games' saved asks (runs/paired-t5-loop.jsonl).
// Verifies every ruled cut category is 0, Guard cost and MP cost stay, instructions carry the key-lead once,
// no option is empty, and reports avg characters and tokens (/4) per ask.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { offer, buildAsk } from '../src/executor/policies.mjs';
import { profileFor } from '../src/lf2data/tables.mjs';
import { resetFrameMemory } from '../src/state/arena.mjs';

const manifest = readFileSync('runs/paired-t5-loop.jsonl', 'utf8')
  .trim().split('\n').map(JSON.parse).filter((r) => r.run && r.status === 0);

const FORBIDDEN = {
  cat1_cast_or_stand: /Cast the attack\.|Attack from where you stand\./,
  cat2_costs_no_mp: /Costs no MP\./,
  cat3_keys_go_in_opt: /keys go in \d+ ticks? from now|which go in \d+ ticks? from now/i,
  cat4_leaves_and_flies_with_arrival: /It leaves \d+ ticks after the keys.*and flies \d+ a tick\..*gets there \d+ ticks after the keys/,
  cat5_step_closer: /You may step closer to the enemy[’']s line before casting\./,
  cat6_ball_class_or_elem_or_reflect: /Normal ball\.|Ice ball \(normal ball\)\.|Piercing ball\.|Ball-breaker\.|Enemy ice sends it back as ice\.|sends a normal ball it touches back at the thrower|it sends enemy balls back|A hit sets the enemy on fire\.|A hit freezes the enemy|It also freezes the enemy solid\./,
  cat7_fan_drift_or_fall_n: /drifting [\d.]+ a tick off it|\(fall \d+/,
  cat8_buys_time: /which stops its attack and buys time/,
  cat10_special_prose: /Charge forward on fire, hitting anything|Turn invisible for \d+ ticks; your MP|Create copies of yourself|Pour fire out in front|Set off a blast around you|Raise a whirlwind in front of you|Heal yourself: you stand still|Grab an enemy within reach and throw it|Make a weapon in your hands to fight with/,
  extra_whirlwind_frozen: /starts its freeze again|lands but does not freeze it again/,
  extra_falling_body: /strong enough to touch a falling body|too weak to touch a falling body|can touch a falling body/,
  r7_held_keeps_going: /keeps going until your MP runs out/,
  r7_ranged_up_close: /Damage is \d+ up close/,
};

const hits = Object.fromEntries(Object.keys(FORBIDDEN).map((k) => [k, 0]));
const examples = {};
let asks = 0, totalChars = 0, instrChars = 0, optChars = 0;
let stateKeysLead = 0, instrOldLead = 0, guardCostCount = 0, mpCostCount = 0, emptyOpts = 0;

for (const g of manifest) {
  for (const l of readFileSync(`runs/${g.run}/judgements.jsonl`, 'utf8').split('\n')) {
    if (!l) continue;
    const j = JSON.parse(l);
    if (!j.arena?.me || !j.arena.threats?.[0]) continue;
    const prof = profileFor(j.arena.me.name);
    if (!prof) continue;
    const a = { ...j.arena, nearest: j.arena.threats[0].gap ?? Infinity };
    resetFrameMemory();
    const offered = offer(a, prof);
    const ask = buildAsk({ arena: a, options: offered, profile: prof, audience: 'student' });
    const qa = ask.questions.action;
    asks++;
    const instr = qa.instructions ?? '';
    instrChars += instr.length;
    if (ask.state?.me?.keys_in_ticks === (a.answerTicks ?? 10)) stateKeysLead++;
    if (/Your keys go in|is drinking and cannot/.test(instr)) instrOldLead++;
    let oc = 0;
    for (const [k, v] of Object.entries(qa.criteria ?? {})) {
      const s = String(v).trim();
      if (!s) emptyOpts++;
      oc += k.length + String(v).length;
      if (/Guard cost /.test(s)) guardCostCount++;
      if (/MP cost \d+/.test(s)) mpCostCount++;
      for (const [name, re] of Object.entries(FORBIDDEN)) {
        if (re.test(s)) {
          hits[name]++;
          examples[name] ??= `${g.run}/${j.tick} ${k}: ${s}`;
        }
      }
    }
    optChars += oc;
    totalChars += instr.length + oc;
  }
}

console.log(JSON.stringify({
  games: manifest.length, asks,
  avgTotalChars: +(totalChars / asks).toFixed(1),
  avgTokensDiv4: +(totalChars / asks / 4).toFixed(1),
  avgInstrChars: +(instrChars / asks).toFixed(1),
  avgOptChars: +(optChars / asks).toFixed(1),
  stateKeysLead, instrOldLead, guardCostCount, mpCostCount, emptyOpts,
  forbiddenHits: hits,
  ...(Object.keys(examples).length ? { examples } : {}),
}, null, 2));

assert.equal(emptyOpts, 0, 'Found empty option text');
assert.equal(stateKeysLead, asks, 'Every ask state.me.keys_in_ticks must equal answerTicks');
assert.equal(instrOldLead, 0, 'Instructions must not repeat keys delay or drink prose');
assert.ok(guardCostCount > 20000, `Expected Guard cost kept (>20000), got ${guardCostCount}`);
assert.ok(mpCostCount > 10000, `Expected MP cost kept (>10000), got ${mpCostCount}`);
for (const [name, n] of Object.entries(hits)) {
  assert.equal(n, 0, `Forbidden category ${name} still appeared ${n} times: ${examples[name]}`);
}
console.log('menu-cuts checks: ok');
