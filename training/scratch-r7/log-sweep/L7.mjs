// L7 log sweep: attacks into downed enemies + MP waste.
// Reads saved logs only. No games, no server.
// Usage: node neon-plan/scratch-r7/log-sweep/L7.mjs
// Output: neon-plan/scratch-r7/log-sweep/L7.json + text report on stdout.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = 'C:/LF2-Remastered';
const RUNS = [
  { run: '2026-12-05T09-02-53', fighter: 'Freeze', vs: 'Henry' },
  { run: '2026-12-05T09-04-21', fighter: 'Louis', vs: 'Firen' },
  { run: '2026-12-05T09-05-39', fighter: 'Louis', vs: 'Rudolf' },
];
const OUT = path.join(ROOT, 'neon-plan/scratch-r7/log-sweep/L7.json');

// Prior scan's 79 pure reflex-cancels to leave out of Q3.
const scan = JSON.parse(fs.readFileSync(path.join(ROOT, 'neon-plan/scratch-r7/local-results/paid-cancel-scan.json'), 'utf8'));
const cancelSet = new Set((scan.wasteful || []).map(e => `${e.run}|${e.tick}`));

const NON_ATTACK = new Set(['wait', 'defend', 'roll_away', 'stay_down', 'run_in', 'run_out',
  'jump_back', 'jump_up', 'jump_over', 'close_in', 'close_distance']);
const isAttack = (p) => {
  if (!p) return false;
  if (NON_ATTACK.has(p)) return false;
  if (/^(flip_|land_|walk)/.test(p)) return false;
  return true;
};
const parseHp = (s) => Number(String(s).split(' ')[0]);
const parseFall = (s) => Number(String(s).split(' ')[0]);
const parseMp = (s) => Number(String(s).split(' ')[0]);
const menuPrice = (t) => { const m = /MP cost (\d+)/.exec(t || ''); return m ? Number(m[1]) : 0; };
// Sentences about the enemy's condition in the picked option's menu text.
function menuClause(text, pick) {
  if (!text) return '(no menu text)';
  if (/special_Sword/.test(pick || '')) {
    return '(no hittability clause: the menu only describes summoning a weapon to hold, not striking the enemy)';
  }
  const sents = String(text).split(/(?<=[.!?])\s+/);
  const kw = /knock|dizz|fall |falling|fall \d|passes through|touch a falling|lying|lie |ground|freeze|frozen|stagger|reel|can.t (be hit|act|block)|cannot (be hit|act)|rising|rise|get up|wake|as it is now|dance of pain|recover|until it lands|until the enemy is up/i;
  const hit = sents.filter(s => kw.test(s) && !/you drop it|you (are|were) knock/i.test(s));
  return hit.length ? hit.join(' ').slice(0, 900) : '(no enemy-condition clause found)';
}
const oursInFlight = (arena) => {
  const own = (arena.ownEnergy || []).filter(e => e.inFlight);
  const mine = (arena.energy || []).filter(e => e.hostile === false && e.inFlight && !e.passed);
  const items = (arena.items || []).filter(e => e.hostile === false && e.inFlight && !e.passed && !e.carried);
  const names = [...own.map(e => `ownEnergy ${e.name} f${e.frame}`),
    ...mine.map(e => `energy ${e.name} f${e.frame}`),
    ...items.map(e => `item ${e.name} f${e.frame}`)];
  return names;
};

const skipped = { no_choice: 0, first_ask: 0 };
const q1 = [], q2 = [], q3 = [], q4 = [], q5 = [];
const perGame = {};
for (const g of RUNS) perGame[g.run] = { q1: 0, q2: 0, q3: 0, q4: 0, q5: 0 };

for (const g of RUNS) {
  const dir = path.join(ROOT, 'jev-harness/runs', g.run);
  const J = fs.readFileSync(path.join(dir, 'judgements.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  const T = fs.readFileSync(path.join(dir, 'ticks.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  const tickRow = new Map(T.map(r => [r.tick, r]));
  const atTick = (t) => tickRow.get(t) || T.reduce((best, r) => (r.tick <= t && (!best || r.tick > best.tick)) ? r : best, null);
  const enemyHp = (r) => (r.threats && r.threats[0] && r.threats[0].hp);
  const rangeRows = (t0, t1) => T.filter(r => r.tick > t0 && r.tick <= t1);

  // consecutive-pick runs for Q5 (judgement order)
  const askSeq = [];
  for (const j of J) {
    const choice = j.answers && j.answers.action && j.answers.action.choice;
    if (!j.questions || !j.questions.action || !j.questions.action.criteria) { skipped.first_ask++; continue; }
    if (!choice) { skipped.no_choice++; continue; }
    askSeq.push({ tick: j.tick, choice, enemy: (j.state.threats[0] || {}).doing });
  }

  for (const j of J) {
    const hasMenu = !!(j.questions && j.questions.action && j.questions.action.criteria);
    const choice = j.answers && j.answers.action && j.answers.action.choice;
    if (!hasMenu || !choice) continue;
    const th = j.state.threats[0] || {};
    const enemyDoing = th.doing || '?';
    const enemyFall = th.fall_meter || '?';
    const fallN = parseFall(th.fall_meter || '0 of 70');
    const text = j.questions.action.criteria[choice];
    const clause = menuClause(text, choice);
    const price = menuPrice(text);
    const base = atTick(j.tick);
    const eHpAt = base && enemyHp(base) != null ? enemyHp(base) : parseHp(th.hp || '0 of 0');
    const meMpAt = base ? base.me.mp : parseMp(j.state.me.mp);
    const w40 = rangeRows(j.tick, j.tick + 40);
    const w60 = rangeRows(j.tick, j.tick + 60);
    // Attribute damage to THIS pick only: HP drops on ticks whose exec carries this pick.
    const hpByTick = new Map(T.map(r => [r.tick, enemyHp(r)]));
    let hpDealt40 = 0, hpDealt60 = 0, hpDropAny60 = 0;
    let prev = eHpAt;
    for (const r of w60) {
      const h = enemyHp(r);
      if (h == null || prev == null) { prev = h; continue; }
      const drop = prev - h;
      if (drop > 0) {
        hpDropAny60 += drop;
        if (r.exec && r.exec.action === choice) {
          if (r.tick <= j.tick + 40) hpDealt40 += drop;
          hpDealt60 += drop;
        }
      }
      prev = h;
    }
    // Attribute MP only to this pick: first exec of it within 30 ticks, drop right after.
    const exec30 = T.find(r => r.tick > j.tick && r.tick <= j.tick + 30 && r.exec && r.exec.action === choice);
    let mpSpent = 0;
    if (exec30 && exec30.me && exec30.me.mp != null) {
      // Only while this pick is still being carried out (later answers supersede within ticks).
      const post = [];
      for (let t = exec30.tick + 1; t <= exec30.tick + 20; t++) {
        const r = tickRow.get(t);
        if (!r || !r.me || r.me.mp == null) continue;
        if (r.exec && r.exec.action !== choice) break;
        post.push(r.me.mp);
      }
      if (post.length) mpSpent = Math.max(0, exec30.me.mp - Math.min(...post));
    }
    const ours = oursInFlight(j.arena || {});
    const row15 = rangeRows(j.tick, j.tick + 15);
    const execHit = row15.find(r => r.exec && r.exec.action === choice);
    const enemyTraj = w60.slice(0, 60).map(r => ((r.threats || [])[0] || {}).doing).filter(Boolean)
      .filter((v, i, a) => a.indexOf(v) === i).join('>');
    const item = {
      run: g.run, tick: j.tick, fighter: g.fighter, vs: g.vs, pick: choice,
      mp_spent: mpSpent, enemy_doing: enemyDoing, enemy_fall: enemyFall,
      menu_clause: clause, connected: hpDealt40 > 0, hp_dealt: hpDealt40,
    };

    // ---- Q1 ----
    let kind = null;
    if (isAttack(choice) && enemyDoing === 'knocked_down') kind = 'lying';
    else if (isAttack(choice) && enemyDoing === 'falling') kind = 'falling';
    else if (isAttack(choice) && enemyDoing === 'dizzy' && ours.length && fallN + 20 > 60) kind = 'dizzy_next_kd';
    if (kind) {
      const offered = Object.keys(j.questions.action.criteria).filter(k => isAttack(k));
      q1.push({ ...item, downed_kind: kind, why:
        `Enemy ${enemyDoing} (fall ${th.fall_meter}) when asked; model picked ${choice} (menu ${price} MP). ` +
        (kind === 'lying' ? `Melee/ranged were hidden by targetDown; weapon-summon ${choice === 'special_Sword' ? 'was the only strike-ish option left' : 'offered: ' + offered.join(',')}. Summoning holds a weapon, it does not hit the downed body.` :
        kind === 'falling' ? `Menu told the model "${clause.slice(0, 220)}". ${hpDealt40 > 0 ? `Connected anyway (juggle, ${hpDealt40} HP in 40 ticks/1.3s).` : 'Whiffed: no enemy HP drop in 40 ticks (1.3 s).'} Enemy then did: ${enemyTraj}.` :
        `Dizzy at fall ${fallN} with ours on the way (${ours.join('; ')}): our in-flight hit already pushes it over 60. Firing ${choice} again is redundant.`) });
      perGame[g.run].q1++;
    }

    // ---- Q2: fired again while ours still on the way and the meter about to tip over ----
    if (isAttack(choice) && ours.length && (fallN >= 40 || enemyDoing === 'falling' || enemyDoing === 'dizzy')) {
      q2.push({ ...item, why:
        `Ours already traveling at ask (${ours.join('; ')}); enemy ${enemyDoing} at fall ${th.fall_meter}. ` +
        `The model fired ${choice} too (menu ${price} MP, actually spent ${mpSpent}). ` +
        `${hpDealt40 > 0 ? `Second hit connected (${hpDealt40} HP) — belt-and-braces.` : 'Second hit did no damage in 40 ticks (1.3 s) — pure overlap.'} ` +
        `Caveat: the log's fall meter reads 0 while falling, so the "over 60" arithmetic for the in-flight object cannot be checked; "already on its way" is in-flight ours + an already-falling/frozen-high enemy. Spent enemy arrows (passed:true) are excluded.` });
      perGame[g.run].q2++;
    }

    // ---- Q3 ----
    if (price > 0 && mpSpent > 0 && hpDealt60 <= 0 && !cancelSet.has(`${g.run}|${j.tick}`)) {
      const stoppedStates = ['staggered', 'frozen', 'dizzy', 'falling', 'knocked_down', 'caught', 'burning'];
      const stopped = w60.some(r => stoppedStates.includes((((r.threats || [])[0]) || {}).doing)) &&
        ['attacking', 'winding_up_attack', 'shooting', 'throwing', 'dashing'].includes(enemyDoing);
      const reflexRow = w60.find(r => r.source === 'reflex');
      const execRow = T.find(r => r.tick > j.tick && r.exec && r.exec.action === choice && r.tick <= j.tick + 90);
      q3.push({ ...item, hp_dealt: hpDealt60, why:
        `${choice}: menu ${price} MP, actually spent ${mpSpent} MP, no enemy HP drop in 60 ticks (2 s). ` +
        (stopped ? 'May have stopped an attack; kept as borderline.' : 'Stopped nothing: enemy was ' + enemyDoing + ' and went ' + enemyTraj + ' with no hit-state onset. ') +
        (reflexRow ? `Reflex acted at tick ${reflexRow.tick}${typeof reflexRow.reflex === 'string' ? ` ("${reflexRow.reflex}")` : ''}` +
          (execRow && reflexRow.tick < execRow.tick ? ' — BEFORE ours was carried out at tick ' + execRow.tick + ', so the reflex had already handled the threat.' : '. ') : 'Reflex never acted in the window. ') +
        (execRow ? `Ours carried out at tick ${execRow.tick}.` : 'Never seen carried out within 90 ticks (3 s).') });
      perGame[g.run].q3++;
    }

    // ---- Q4 ----
    if (/^then_/.test(choice)) {
      const keyHit = row15.find(r => (r.pressed || []).length || (r.keys || []).length);
      q4.push({ ...item, executed: !!execHit, key_pressed: !!keyHit,
        frame_entered: execHit ? `me.frame ${atTick(j.tick).me.frame}->${execHit.me.frame} via exec at ${execHit.tick}` : 'no exec row',
        why: execHit ? `Follow-up carried out at tick ${execHit.tick}.` : 'Follow-up never reached the executor in 15 ticks (0.5 s).' });
      perGame[g.run].q4++;
    }
  }

  // ---- Q5: repeats, never-executed, reflex fights ----
  let runStart = 0;
  for (let i = 1; i <= askSeq.length; i++) {
    if (i < askSeq.length && askSeq[i].choice === askSeq[runStart].choice) continue;
    const len = i - runStart;
    if (len >= 5) {
      const s = askSeq[runStart], e = askSeq[i - 1];
      const foes = [...new Set(askSeq.slice(runStart, i).map(a => a.enemy))].join(',');
      const span = T.filter(r => r.tick >= s.tick && r.tick <= e.tick);
      const execd = [...new Set(span.map(r => r.exec && r.exec.action))].filter(Boolean).join(',');
      const mes = [...new Set(span.map(r => r.me && r.me.doing))].filter(Boolean).join(',');
      q5.push({ run: g.run, tick: s.tick, fighter: g.fighter, vs: g.vs, pick: `${s.choice} x${len}`,
        mp_spent: 0, enemy_doing: foes, enemy_fall: '', menu_clause: `same pick in ${len} consecutive asks, ticks ${s.tick}-${e.tick}`,
        connected: null, hp_dealt: null,
        why: `Repeated ${len}x. Enemy through the run: ${foes}. We were: ${mes}. Executor ran: ${execd}. ` +
        (s.choice === 'punch_held' ? 'Grab follow-up vs a caught (held) enemy: each lands while held, legitimate.' :
        !span.some(r => r.exec && r.exec.action === s.choice) ? 'Pick never executed during the run (stunned or superseded) — repetition cost nothing.' :
        'Check ticks for whether each connected.') });
      perGame[g.run].q5++;
    }
    runStart = i;
  }
  // picks the executor never carried out (within 90 ticks) + reflex fights
  const J2 = fs.readFileSync(path.join(dir, 'judgements.jsonl'), 'utf8').trim().split('\n').map(JSON.parse)
    .filter(j => j.questions && j.questions.action && j.questions.action.criteria && j.answers && j.answers.action && j.answers.action.choice);
  for (const j of J2) {
    const c = j.answers.action.choice;
    if (!isAttack(c)) continue;
    const done = T.some(r => r.tick > j.tick && r.tick <= j.tick + 90 && r.exec && r.exec.action === c);
    if (!done) {
      const pre = T.find(r => r.tick > j.tick && r.tick <= j.tick + 30 && r.source === 'reflex' && r.exec && r.exec.action !== c);
      q5.push({ run: g.run, tick: j.tick, fighter: g.fighter, vs: g.vs, pick: c, mp_spent: 0,
        enemy_doing: (j.state.threats[0] || {}).doing, enemy_fall: (j.state.threats[0] || {}).fall_meter,
        menu_clause: 'executor never ran it within 90 ticks (3 s)', connected: false, hp_dealt: 0,
        why: pre ? `Preempted by the reflex: it ran ${pre.exec.action} at tick ${pre.tick}.` +
          (typeof pre.reflex === 'string' ? ` Reflex reason: "${pre.reflex}".` : '') +
          (pre.exec.action === 'grab' ? ' The grab held the enemy and the held-beatdown did the damage instead.' : '')
          : 'Answer never reached the executor: superseded by a newer answer (executor/by shows another move).' });
      perGame[g.run].q5++;
    }
  }
}

const out = { slot: 'L7', games: RUNS.map(g => g.run), skipped,
  q1_downed_attacks: q1, q2_next_hit_knocks_down: q2, q3_mp_waste: q3, q4_chains: q4, q5_odd: q5 };
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log('wrote ' + OUT);
console.log('per-game counts: ' + JSON.stringify(perGame));
console.log(`skipped no_choice=${skipped.no_choice} first_ask=${skipped.first_ask}`);
console.log(`Q1=${q1.length} Q2=${q2.length} Q3=${q3.length} Q4=${q4.length} Q5=${q5.length}`);
