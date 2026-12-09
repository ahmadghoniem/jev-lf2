// L2 sweep: attacks into a downed enemy + MP waste (Rudolf games, 4 runs).
// Reads saved logs only. Run from C:/LF2-Remastered:
//   node training/scratch-r7/log-sweep/L2.mjs
// Writes: training/scratch-r7/log-sweep/L2.json
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { once } from 'node:events';

const ROOT = 'C:/LF2-Remastered';
const RUNS = ['2026-12-05T00-57-11', '2026-12-05T08-46-11', '2026-12-05T09-13-14', '2026-12-05T09-15-01'];
const INFO = {
  '2026-12-05T00-57-11': { fighter: 'Rudolf', vs: 'John' },
  '2026-12-05T08-46-11': { fighter: 'Rudolf', vs: 'Deep' },
  '2026-12-05T09-13-14': { fighter: 'Rudolf', vs: 'John' },
  '2026-12-05T09-15-01': { fighter: 'Rudolf', vs: 'Deep' },
};

// Anything but these counts as an attack (spec list + jump_attack/grab/then_* are attacks).
const NON_ATTACK = new Set(['wait', 'defend', 'close_distance', 'close_in', 'run_in', 'run_out',
  'roll_away', 'jump_up', 'jump_over', 'jump_back', 'stay_down', 'flip_up',
  'land_roll', 'land_dash_away', 'land_dash_toward']);
const isAttack = (p) => !!p && !NON_ATTACK.has(p);
const STAR_FALL = 20; // Rudolf star: menu "this hit (fall 20)"

async function readLines(path) {
  const rows = [];
  const rl = createInterface({ input: (await import('node:fs')).createReadStream(path), crlfDelay: Infinity });
  rl.on('line', (l) => { if (l.trim()) rows.push(JSON.parse(l)); });
  await once(rl, 'close');
  return rows;
}

function clauseAbout(text) {
  if (!text) return '';
  const out = [];
  const re = /On the enemy as it is now[^.]*\.|The enemy is (?:falling|lying|down|knocked down|dizzy|up)[^.]*\./gi;
  let m; while ((m = re.exec(text))) out.push(m[0]);
  return out.join(' ');
}

async function loadRun(run) {
  const dir = `${ROOT}/jev-harness/runs/${run}`;
  const judgements = await readLines(`${dir}/judgements.jsonl`);
  const ticks = await readLines(`${dir}/ticks.jsonl`);
  const tickByTick = new Map(ticks.map((t) => [t.tick, t]));
  return { judgements, ticks, tickByTick };
}
const enemyAt = (t) => (t?.threats?.[0]) || null;
function oursInFlight(t) {
  return (t?.items || []).some((i) => i.side === 'ours' && (i.inFlight || i.state === 'flying'));
}
function mpSpent(tickByTick, askTick, W = 25) {
  // actual MP spent by this pick: first instant tick-to-tick drop >= 10 in window
  // (spend deducts at once: shoot 15, disappear 350; regen is ~1/tick so drops read ~14-15)
  for (let t = askTick + 1; t <= askTick + W; t++) {
    const a = tickByTick.get(t - 1)?.me?.mp, b = tickByTick.get(t)?.me?.mp;
    if (a != null && b != null && a - b >= 10) return a - b;
  }
  return 0;
}
function hpDealt(tickByTick, askTick, W) {
  const base = enemyAt(tickByTick.get(askTick))?.hp;
  if (base == null) return { dealt: 0, base: null, dropTick: null, dropDoing: null };
  let min = base, dropTick = null;
  for (let t = askTick + 1; t <= askTick + W; t++) {
    const h = enemyAt(tickByTick.get(t))?.hp;
    if (h != null && h < min) { min = h; if (dropTick == null) dropTick = t; }
  }
  return { dealt: Math.max(0, base - min), base, dropTick,
    dropDoing: dropTick != null ? enemyAt(tickByTick.get(dropTick))?.doing : null };
}
function stopObserved(tickByTick, askTick, W = 60) {
  // enemy enters a stopped state within W ticks (generous to the model)
  const STOP = new Set(['knocked_down', 'falling', 'dizzy', 'broken_guard']);
  for (let t = askTick + 1; t <= askTick + W; t++) {
    const d = enemyAt(tickByTick.get(t))?.doing;
    if (d && STOP.has(d)) return { stopped: true, at: t, doing: d };
  }
  return { stopped: false, at: null, doing: null };
}
function kdWithin(tickByTick, askTick, W = 40) {
  for (let t = askTick + 1; t <= askTick + W; t++) {
    if (enemyAt(tickByTick.get(t))?.doing === 'knocked_down') return t;
  }
  return null;
}
function carryTick(tickByTick, askTick, pick, W = 60) {
  for (let t = askTick + 1; t <= askTick + W; t++) {
    const e = tickByTick.get(t)?.exec;
    if (e?.action === pick && String(e?.by || '').startsWith('model')) return t;
  }
  return null;
}
function reflexBefore(tickByTick, askTick, untilTick) {
  for (let t = askTick + 1; t <= untilTick; t++) {
    if (tickByTick.get(t)?.source === 'reflex') return t;
  }
  return null;
}
function attackOptions(menu) {
  return Object.keys(menu || {}).filter(isAttack);
}

// ---- prior scan exclusion (79 pure cancels) ----
const paid = JSON.parse(readFileSync(`${ROOT}/jev-harness/training/scratch-r7/local-results/paid-cancel-scan.json`, 'utf8'));
const wastefulSet = new Set((paid.wasteful || []).map((w) => `${w.run}:${w.tick}`));

const out = { slot: 'L2', games: RUNS, skipped: { no_choice: 0, first_ask: 0 },
  q1_downed_attacks: [], q2_next_hit_knocks_down: [], q3_mp_waste: [], q4_chains: [], q5_odd: [] };

for (const run of RUNS) {
  const { judgements, tickByTick } = await loadRun(run);
  const { fighter, vs } = INFO[run];
  // Q5 run detection needs ordered asks
  let streak = null;
  const streaks = [];
  for (const j of judgements) {
    const ch = j.answers?.action?.choice;
    if (!ch) { out.skipped.no_choice++; }
    const crit = j.questions?.action?.criteria;
    if (!crit) { out.skipped.first_ask++; }
    if (!ch || !crit) continue;
    if (streak && streak.pick === ch) streak.ticks.push(j.tick);
    else { if (streak) streaks.push(streak); streak = { pick: ch, ticks: [j.tick] }; }
  }
  if (streak) streaks.push(streak);

  for (const j of judgements) {
    const ch = j.answers?.action?.choice;
    if (!ch) continue;
    const crit = j.questions?.action?.criteria;
    if (!crit) continue;
    const tick = j.tick;
    const th = j.state?.threats?.[0] || {};
    const doing = th.doing || '?';
    const fallNum = parseInt(String(th.fall_meter || '0').split(' ')[0], 10) || 0;
    const trow = tickByTick.get(tick);
    const menuText = crit[ch] || '';
    const clause = clauseAbout(menuText);
    const mpCost = (/MP cost (\d+)/.exec(menuText) || [])[1] || '0';
    const atk = isAttack(ch);

    // ---- Q1 ----
    let kind = null;
    if (atk && doing === 'knocked_down') kind = 'lying';
    else if (atk && doing === 'falling') kind = 'falling';
    else if (atk && doing === 'dizzy' && oursInFlight(trow)) kind = 'dizzy_next_kd';
    if (kind) {
      const mp = mpSpent(tickByTick, tick);
      const { dealt, dropTick, dropDoing } = hpDealt(tickByTick, tick, 40);
      const kdAt = kdWithin(tickByTick, tick, 40);
      const offered = attackOptions(crit).filter((o) => o !== ch);
      const dropNote = dealt > 0 ? ` First HP drop at tick ${dropTick}, enemy then ${dropDoing}.` : ' No enemy HP drop within 40 ticks (whiffed or blocked with no chip).';
      let why = '';
      if (kind === 'lying') why = `state showed enemy knocked_down (menu hides attacks only while lying, yet ${ch} was offered and picked); fall resets to 0 on knockdown so meter hid nothing here.`;
      if (kind === 'falling') why = `menu told the model plainly ("${clause || 'no clause found'}"); state showed falling with fall_meter 0 of 70 (meter resets when the fall starts, so 0 looks safe but means unhittable). Model fired anyway.`;
      if (kind === 'dizzy_next_kd') {
        why = `dizzy at fall ${fallNum} of 70 with our star already flying; any star hit adds fall ${STAR_FALL}, so ${fallNum}+${STAR_FALL}=${fallNum + STAR_FALL} > 60 knocks down. Firing again spends MP to hit a body about to be unhittable.` +
          (kdAt ? ` KD observed at tick ${kdAt}.` : ' No KD within 40 ticks (in-flight hit missed/was blocked).');
      }
      out.q1_downed_attacks.push({ run, tick, fighter, vs, pick: ch, mp_spent: mp,
        enemy_doing: doing, enemy_fall: th.fall_meter || '?', menu_clause: clause || '(no enemy-condition clause in menu text)',
        connected: dealt > 0, hp_dealt: dealt, why: why + dropNote + ` Offered attacks: [${offered.join(', ')}]. Menu MP cost ${mpCost}.`,
        downed_kind: kind });
    }

    // ---- Q2 ----
    if (atk && oursInFlight(trow) && fallNum + STAR_FALL > 60 && doing !== 'knocked_down') {
      const kdAt = kdWithin(tickByTick, tick, 40);
      const { dealt } = hpDealt(tickByTick, tick, 40);
      const mp = mpSpent(tickByTick, tick);
      out.q2_next_hit_knocks_down.push({ run, tick, fighter, vs, pick: ch, mp_spent: mp,
        enemy_doing: doing, enemy_fall: th.fall_meter || '?', menu_clause: clause || '(no enemy-condition clause)',
        connected: dealt > 0, hp_dealt: dealt,
        why: `our star(s) already flying at ask tick; enemy fall ${fallNum} + star fall ${STAR_FALL} = ${fallNum + STAR_FALL} > 60, so the in-flight hit knocks down on connect. Firing again adds a shot at an enemy about to be unhittable.` +
          (kdAt ? ` KD observed at tick ${kdAt} (before a new star could arrive).` : ' No KD within 40 ticks.') });
    }

    // ---- Q3 (only attack picks actually carried out: else the MP drop belongs to a later pick;
    // and only picks that cost MP themselves: free picks can't spend) ----
    const menuCost = parseInt((/MP cost (\d+)/.exec(menuText) || [])[1] || '0', 10);
    if (!wastefulSet.has(`${run}:${tick}`) && atk && menuCost > 0) {
      const cy0 = carryTick(tickByTick, tick, ch, 25);
      if (cy0 != null) {
        const mp = mpSpent(tickByTick, cy0, 20);
        if (mp > 0) {
          const { dealt } = hpDealt(tickByTick, tick, 60);
          const stop = stopObserved(tickByTick, tick, 60);
          if (dealt === 0 && !stop.stopped) {
            const rx = reflexBefore(tickByTick, tick, cy0);
            out.q3_mp_waste.push({ run, tick, fighter, vs, pick: ch, mp_spent: mp,
              enemy_doing: doing, enemy_fall: th.fall_meter || '?', menu_clause: clause || '(no enemy-condition clause)',
              connected: false, hp_dealt: 0,
              why: `MP dropped ${mp} after carry at tick ${cy0}, but no enemy HP drop and no stop (KD/fall/dizzy/guardbreak) within 60 ticks.` +
                (rx ? ` Reflex acted first at tick ${rx} (handled before carry).` : '') +
                (doing === 'falling' || doing === 'knocked_down' ? ' Fired at a downed enemy.' : '') });
          }
        }
      }
    }

    // ---- Q4 ----
    if (ch.startsWith('then_')) {
      let executed = false, keyTick = null, keyVal = '', frameAt = trow?.me?.frame, frameEntered = false;
      for (let t = tick + 1; t <= tick + 15; t++) {
        const r = tickByTick.get(t);
        if (!r) continue;
        if (!executed && r.exec?.action === ch) executed = true;
        if (keyTick == null && ((r.pressed || []).length || (r.keys || []).length)) { keyTick = t; keyVal = JSON.stringify(r.pressed || r.keys); }
        if (!frameEntered && frameAt != null && r.me?.frame != null && r.me.frame !== frameAt) frameEntered = true;
      }
      out.q4_chains.push({ run, tick, fighter, vs, pick: ch, mp_spent: mpSpent(tickByTick, tick),
        enemy_doing: doing, enemy_fall: th.fall_meter || '?', menu_clause: clause || '(no enemy-condition clause)',
        connected: hpDealt(tickByTick, tick, 15).dealt > 0, hp_dealt: hpDealt(tickByTick, tick, 15).dealt,
        executed, key_pressed: keyTick != null, frame_entered: frameEntered,
        why: executed ? `exec showed ${ch} within 15 ticks; first keys at tick ${keyTick ?? '?'} ${keyVal}; me.frame ${frameAt} ${frameEntered ? 'changed (proxy for follow-up frames; exact frame numbers not checked)' : 'never changed'}.`
          : `exec never showed ${ch} within 15 ticks (combo window likely shut; me stayed in ${trow?.me?.doing} frame ${frameAt}).` });
    }

    // ---- Q5c: reflex fought the pick (common schema; kind folded into why) ----
    if (atk) {
      const cy = carryTick(tickByTick, tick, ch, 15);
      const rx = reflexBefore(tickByTick, tick, tick + 15);
      if (rx != null && (cy == null || rx < cy)) {
        const rrow = tickByTick.get(rx);
        out.q5_odd.push({ run, tick, fighter, vs, pick: ch, mp_spent: mpSpent(tickByTick, tick),
          enemy_doing: doing, enemy_fall: th.fall_meter || '?', menu_clause: clause || '',
          connected: hpDealt(tickByTick, tick, 15).dealt > 0, hp_dealt: hpDealt(tickByTick, tick, 15).dealt,
          why: `[reflex_overrode] ask ${tick} picked ${ch}; reflex acted at ${rx} (${rrow?.exec?.action}, ${rrow?.reflex || ''}) before any model carry${cy ? ` (carried at ${cy})` : ' (no carry within 15 ticks)'}.` });
      }
    }
  }

  // ---- Q5a: repeat runs (consecutive same pick, len>=5; common schema) ----
  for (const s of streaks) {
    if (s.ticks.length >= 5) {
      const doings = [];
      for (const t of s.ticks) {
        const jj = judgements.find((x) => x.tick === t);
        doings.push(`${t}:${jj?.state?.threats?.[0]?.doing}`);
      }
      const first = judgements.find((x) => x.tick === s.ticks[0]);
      out.q5_odd.push({ run, tick: s.ticks[0], fighter, vs, pick: s.pick, mp_spent: 0,
        enemy_doing: first?.state?.threats?.[0]?.doing || '?', enemy_fall: first?.state?.threats?.[0]?.fall_meter || '?',
        menu_clause: '', connected: false, hp_dealt: 0,
        why: `[repeat_run] ${s.pick} x${s.ticks.length} in a row, ticks ${s.ticks[0]}-${s.ticks[s.ticks.length - 1]} (~${((s.ticks[s.ticks.length - 1] - s.ticks[0]) / 30).toFixed(1)}s). Enemy through run: ${doings.slice(0, 24).join(', ')}${doings.length > 24 ? '...' : ''}.` });
    }
  }
  // ---- Q5b: attack picks never carried out (common schema) ----
  for (const j of judgements) {
    const ch = j.answers?.action?.choice;
    if (!ch || !isAttack(ch)) continue;
    if (!j.questions?.action?.criteria) continue;
    if (carryTick(tickByTick, j.tick, ch, 60) == null) {
      out.q5_odd.push({ run, tick: j.tick, fighter, vs, pick: ch, mp_spent: 0,
        enemy_doing: j.state?.threats?.[0]?.doing || '?', enemy_fall: j.state?.threats?.[0]?.fall_meter || '?',
        menu_clause: '', connected: false, hp_dealt: hpDealt(tickByTick, j.tick, 60).dealt,
        why: `[never_carried] ${ch} picked at ${j.tick} but exec never showed it within 60 ticks.` });
    }
  }
}

mkdirSync(`${ROOT}/jev-harness/training/scratch-r7/log-sweep`, { recursive: true });
writeFileSync(`${ROOT}/jev-harness/training/scratch-r7/log-sweep/L2.json`, JSON.stringify(out, null, 1));
const per = {};
for (const r of RUNS) per[r] = { q1: 0, q2: 0, q3: 0, q4: 0, q5: 0 };
for (const e of out.q1_downed_attacks) per[e.run].q1++;
for (const e of out.q2_next_hit_knocks_down) per[e.run].q2++;
for (const e of out.q3_mp_waste) per[e.run].q3++;
for (const e of out.q4_chains) per[e.run].q4++;
for (const e of out.q5_odd) per[e.run].q5++;
console.log(JSON.stringify({ skipped: out.skipped, perRun: per,
  q1: out.q1_downed_attacks.length, q2: out.q2_next_hit_knocks_down.length,
  q3: out.q3_mp_waste.length, q4: out.q4_chains.length, q5: out.q5_odd.length }, null, 1));
console.log('wrote training/scratch-r7/log-sweep/L2.json');
