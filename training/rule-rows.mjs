/**
 * Part 2 rule rows (council lf2-s10 round 1: Seats B and C agree on these three rules; the owner, 12-01: the council
 * vets the rules, a disputed one gets no rows). Rows for options no logged game ever picked, labelled by a rule over a
 * moment rebuilt from a training game's log with today's harness, each kept only if the rule's checks pass:
 *
 *   dizzy  The enemy in the dance of pain (state 16): the most damage you can pay for among the moves whose hit lands
 *          before it recovers, by the menu's own timing (melee: "this lands N ticks after them, before it recovers";
 *          a shot: its keys, its start and its flight to the enemy's distance, on the line and past its dead zone; the
 *          grab: "walking in and catching it takes N ticks"); a hit that would kill comes first, earliest landing.
 *          The grab counts as 4 punches and a throw (the owner, open-issues #6). Nothing that lands in time: no row.
 *          (The owner, lf2-s6: "highest damage that lands; grab when that's complicated".)
 *   hold   Holding the enemy by the neck: punch until 4 punches (counted from the log's frames, entries into 122),
 *          then throw (the owner chose 4 punches and a throw, open-issues #6).
 *   follow A follow-up (`then_*`) the menu offers: taken when it is paid for and its hit can touch the enemy: not
 *          "above the N this round's strike reaches", not too weak for a falling body, and for a ball round the enemy
 *          on our line (|dz| <= 16) in front. A round its own text says cannot touch the enemy is pushed down
 *          (`unlike`); a payable round with no such check passing gets no row.
 * No rule rows for the jump attack, jump_up/jump_over or the landing's moves (both seats: outcome rows only).
 *
 * Only training games: not val, not sealed (data-r8/split.json), and the counterfactual test moments' windows kept out.
 * Thin fighters get synthetic dizzy moments: their own real training arenas with the enemy put into the dance of pain
 * at a swept distance and MP (lf2-s6 item 4, lf2-s10 Seat C), labelled by the same rule.
 *
 *   cd jev-harness && STUDENT_VARIANT=calc STUDENT_NUMBERS=shown node ../neon-plan/rule-rows.mjs \
 *     --split ../neon-plan/data-r8/split.json --scored ../neon-plan/data-r8/scored.jsonl --out <data dir>
 * Writes <out>/rules.jsonl (rows in export-r4.mjs's format, cat 'rule') and <out>/rules-report.json (counts by fighter
 * and rule, rejections by reason, and the label check: what the logged move did against the rule's label).
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const H = 'file:///C:/LF2-Remastered/jev-harness/src';
const { offer, buildAsk } = await import(`${H}/executor/policies.mjs`);
const { resetFrameMemory } = await import(`${H}/state/arena.mjs`);
const { profileFor, framesFor } = await import(`${H}/lf2data/tables.mjs`);
const { VARIANT, NUMBERS } = await import(`${H}/state/student.mjs`);
const { nextWindow, linkName } = await import(`${H}/lf2data/frames.mjs`);

const arg = (k, d) => (process.argv.includes(`--${k}`) ? process.argv[process.argv.indexOf(`--${k}`) + 1] : d);
const OUT = arg('out');
const SPLIT = JSON.parse(readFileSync(arg('split'), 'utf8'));
const RUNS_DIR = 'C:/LF2-Remastered/jev-harness/runs';
const PER_EPISODE = 2, THIN = 30, HOLD_PUNCH = 122, LINE = 16, WINDOW = 45;
const heldOut = new Set([...(SPLIT.val ?? []), ...(SPLIT.sealed ?? [])]);
const nearTest = (run, tick) => (SPLIT.test?.[run] ?? []).some((x) => Math.abs(x - tick) <= (SPLIT.testWindow ?? 0));
// `--from val`: the same rules over the val games only, as an offline probe of the trained students (lf2-s10 round 6:
// val has no rule rows, so nothing tests whether the hold and dizzy rules were learned). Never the sealed games.
const FROM = arg('from', 'train');
const valRuns = new Set(SPLIT.val ?? []);
const runs = [...new Set(readFileSync(arg('scored'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).run))]
  .filter((r) => (FROM === 'val' ? valRuns.has(r) : !heldOut.has(r))).slice(0, Number(arg('max-runs', Infinity)));

const num = (re, s) => { const m = re.exec(s); return m ? Number(m[1]) : null; };
const paid = (text, mp) => { const c = num(/MP cost (\d+)/, text); return c == null || c <= mp || /still works when MP runs out|taken as it plays/.test(text); };

/** The damage the option's text gives at the enemy's distance now (first round of a repeating shot). */
function damageOf(name, text, gap) {
  const superPunch = num(/this becomes the super punch \(damage (\d+)\)/, text);
  if (superPunch != null) return superPunch;
  const now = num(/At the enemy's distance now it hits for (\d+)/, text);
  if (now != null) return now;
  const all = num(/for (\d+) in all/, text);
  if (all != null && !/Pressing Attack again/.test(text.split('for')[0])) return all;
  const bands = /Its damage drops with distance: ([^.]*)\./.exec(text);
  if (bands) {
    for (const m of bands[1].matchAll(/(\d+) (?:within|to) about (\d+)/g)) if (gap <= Number(m[2])) return Number(m[1]);
    return 0;
  }
  return num(/Damage is (\d+)/, text) ?? 0;
}

/** Ticks from now until the option's hit lands on the dizzy enemy, or null when the text can't say it lands. */
function landsIn(name, text, a) {
  if (/recovers before|walk into line first|line up first|beyond its reach|out of its reach, so|closing in first/.test(text)
    && !/this lands \d+ ticks after them, before it recovers|running in and hitting takes|walking in and catching it takes/.test(text)) return null;
  const k = /Your keys go in (\d+) ticks? from now(?: and this lands (\d+)|; running in and hitting takes (\d+)|; walking in and catching it takes (\d+))/.exec(text);
  if (k) return Number(k[1]) + Number(k[2] ?? k[3] ?? k[4]);
  const shot = /It leaves (\d+) ticks after the keys and flies (\d+) a tick/.exec(text);
  if (shot) {
    const dead = /Misses if overlapping \(under about (\d+) away; the enemy is (\d+) away\)/.exec(text);
    if (dead && Number(dead[2]) < Number(dead[1])) return null;
    const t = a.threats[0];
    if (Math.abs(t.dz ?? 0) > LINE || t.infront === false) return null;
    return (a.answerTicks ?? 3) + Number(shot[1]) + Math.ceil((t.gap ?? 0) / Number(shot[2]));
  }
  const hits = num(/It hits (\d+) ticks after the keys/, text);
  if (hits != null && /already inside its reach|inside its reach now|In reach: no run/.test(text)) return (a.answerTicks ?? 3) + hits;
  return null;
}
// The menu's own knock-down statement for the enemy as it is now ("On the enemy as it is now, its hit knocks it down").
const knocksDown = (text) => /On the enemy as it is now,[^.]*knocks? it down/.test(text);

const NOT_ATTACKS = new Set(['wait', 'defend', 'close_in', 'close_distance', 'run_in', 'run_out', 'roll_away', 'jump_back',
  'jump_up', 'jump_over', 'rush_attack', 'special_flute']);
/**
 * The owner's dizzy rule (c20dcd73:83): "Training labels would pick the strongest knock-down you can pay for and fall
 * back to the grab otherwise: that's a good idea" (and lf2-s6: "highest damage that lands; grab when that's
 * complicated"). The strongest knock-down, by the menu's damage at this distance, among the moves paid for whose hit
 * lands before the dizzy ends by the menu's own timing; none: the grab, if its catch starts before it recovers. The
 * grab is a fallback, not ranked as 4 punches and a throw (lf2-s10 round 2, Seat C); the hold is its own rule.
 */
const GRAB_HOLD = 60;
function dizzyLabel(teacher, a) {
  const t = a.threats[0];
  const left = num(/it stays dizzy (\d+) more/, teacher.grab ?? '') ?? num(/dance of pain for (\d+) more ticks/, Object.values(teacher).join(' '));
  if (left == null) return { why: 'no dizzy time' };
  const cands = [];
  for (const [name, text] of Object.entries(teacher)) {
    if (NOT_ATTACKS.has(name) || name === 'grab' || name.startsWith('then_') || name.startsWith('land_')) continue;
    // Inside reach the executor sends a run or dash attack as the plain attack (actions.mjs:880), which is its own
    // candidate with its own damage and timing: the charge's numbers would rank a move that never plays (lf2-s10 round
    // 3, Seat C: 313 rows, e.g. Henry's arrow ranked as a 45-damage dash).
    if ((name === 'run_attack' || name === 'dash_attack') && /In reach: no run/.test(text)) continue;
    // D1: no rule rows for the jump moves (lf2-s10 round 4, Seat C: 35 jump_attack targets).
    if (name.startsWith('jump_')) continue;
    if (!paid(text, a.me.mp ?? 0) || !knocksDown(text)) continue;
    const at = landsIn(name, text, a);
    const dmg = damageOf(name, text, t.gap ?? 0);
    if (at != null && at <= left && dmg > 0) cands.push({ name, at, dmg });
  }
  // Any hit on a dizzy enemy knocks it down, even a 20 punch, so a weak knock-down would always beat the grab. The
  // owner (2026-12-01, asked after lf2-s10 round 4, Seat A's D5): "Grab beats weak hits": a knock-down wins over a grab
  // that catches in time only when it deals more than the hold (4 punches of 15 = 60 before the throw).
  const g = teacher.grab ?? '';
  const grabInTime = /walking in and catching it takes \d+/.test(g) && !/recovers before/.test(g);
  const best = cands.sort((x, y) => y.dmg - x.dmg || x.at - y.at)[0];
  const list = cands.map((c) => `${c.name}:${c.dmg}@${c.at}`);
  if (best && (best.dmg > GRAB_HOLD || !grabInTime)) return { label: best.name, why: 'strongest knock-down that lands', cands: list, left };
  if (grabInTime) return { label: 'grab', why: best ? 'the grab beats a weak knock-down' : 'no knock-down lands: the grab', cands: list, left };
  return { why: 'nothing lands in time' };
}

/** Whether the frames a link leads to throw something within their first frames (a ball, an arrow, a star). */
function throwsAt(frames, to) {
  for (let id = to, n = 0; frames?.[id] && n < 12; n++) {
    if (frames[id].opoint?.length) return true;
    const next = frames[id].next;
    if (next === 999 || next <= 0 || next === id) break;
    id = Math.abs(next);
  }
  return false;
}
/**
 * Another round of a throwing chain (a ball, arrow or star round; lf2-s10 round 2): taken when it is paid for and a
 * straight shot can meet the enemy: on our line (|dz| <= 16) in front, past the dead zone, the enemy on the ground and
 * hittable (not falling, lying, getting up, burning or in the air), nothing coming at us (no danger in the state), and
 * no force field up. Strike rounds (punch combos, sword rounds, the run attack) get no rule rows: their contact needs
 * the boxes at the moment of the hit, which the logs don't give (Seat C). No push-down rows: a "cannot" needs proof.
 */
// Follow rows are off (lf2-s10 round 3, Seats A and C): no arrival check for the thrown ball (range, drift, launch delay,
// where the target is when it gets there), and on 814 rows the logged action was never the labelled round. `--follow` turns
// them back on for a study, not for training.
const FOLLOW = process.argv.includes('--follow');
// A burning body has no fall gate (px.js @895685, LEDGER): Firen's balls juggle it, so burning is hittable here.
const NOT_HITTABLE = new Set(['knocked_down', 'lying', 'getting_up', 'falling', 'in_the_air', 'flipping', 'rolling']);
function followLabel(teacher, a, state) {
  const t = a.threats[0];
  const frames = framesFor(a.me.id);
  const win = nextWindow(frames, a.me.frame, a.me.waiting ?? 0);
  const links = win?.links ?? [];
  const rounds = Object.entries(teacher).filter(([k, v]) => k.startsWith('then_') && /^Another round of /.test(v));
  if (!rounds.length) return null;
  const blocked = (state?.danger ?? []).length > 0 ? 'something coming at us'
    : (state?.danger ?? []).some((d) => /force field/.test(d.what ?? '')) || /casting/.test(t.doing ?? '') ? 'a force field'
    : NOT_HITTABLE.has(t.doing) || (t.y ?? 0) < 0 ? `enemy ${t.doing}`
    : Math.abs(t.dz ?? 0) > LINE || t.infront === false ? 'enemy off our line'
    : (t.gap ?? 0) < 40 ? 'inside the dead zone' : null;
  for (const [name, text] of rounds) {
    const link = links.find((l) => `then_${linkName(frames, l, links)}` === name);
    if (!link || !throwsAt(frames, link.to)) continue;
    if (blocked) return { why: blocked };
    if (!paid(text, a.me.mp ?? 0) || /too weak to touch a falling body/.test(text)) continue;
    return { label: name, rk: 'pos', why: 'a throwing round that can meet the enemy' };
  }
  return { why: 'no throwing round, or not paid' };
}

function asRow({ id, run, a, profile, options, label, rk, rule, why, logged, synthetic = false }) {
  const ask = buildAsk({ arena: a, options, profile, audience: 'student' });
  const qa = ask.questions.action;
  if (!(label in (qa.criteria ?? {}))) return null;
  const teacher = buildAsk({ arena: a, options, profile, audience: 'teacher' }).questions.action.criteria;
  const blocked = Object.keys(qa.criteria).filter((n) => !paid(String(teacher[n] ?? ''), a.me.mp ?? 0));
  return {
    id, run, character: a.me.name, version: 'r8', names: { me: a.me.name, threats: [a.threats[0].name] }, state: ask.state,
    questions: { action: { instructions: qa.instructions, options: qa.criteria, target: { [label]: 1 }, blocked, ...(qa.calc && { calc: qa.calc }) } },
    // Hold rows at full weight; dizzy rows from logs at 1, synthetic ones and follow rows at 0.5 (Seat A, round 2).
    weight: rule === 'follow' || synthetic || rk === 'unlike' ? 0.5 : 1, rk, cat: 'rule', rule,
    outcome: { action: logged, rule, why, synthetic, tags: [`rule_${rule}`] },
  };
}

const rows = [], report = { variant: VARIANT, numbers: NUMBERS, runs: runs.length, kept: {}, rejected: {}, check: {} };
const bump = (o, k) => { o[k] = (o[k] ?? 0) + 1; };
const checks = { dizzy: [], hold: [], follow: [] };
const arenasByFighter = new Map();

for (const run of runs) {
  const jf = `${RUNS_DIR}/${run}/judgements.jsonl`, tf = `${RUNS_DIR}/${run}/ticks.jsonl`;
  if (!existsSync(jf) || !existsSync(tf)) continue;
  const ticks = new Map();
  for (const l of readFileSync(tf, 'utf8').split('\n')) { if (!l) continue; try { const x = JSON.parse(l); ticks.set(x.tick, x); } catch {} }
  const hpAfter = (tick, slot, win = WINDOW) => { const e0 = ticks.get(tick)?.threats?.find((x) => x.slot === slot)?.hp; let e1 = e0; for (let k = 1; k <= win; k++) { const v = ticks.get(tick + k)?.threats?.find((x) => x.slot === slot)?.hp; if (v != null) e1 = v; } return e0 != null && e1 != null ? e0 - e1 : null; };
  // punches into the current hold, from the frames: entries into 122 since the catch
  const punchesAt = (tick) => { let n = 0, prev = null; for (let k = tick; k > tick - 120; k--) { const f = ticks.get(k)?.me?.frame; if (f == null) break; if (f < 120 || f > 123) break; if (f === HOLD_PUNCH && prev !== HOLD_PUNCH) n++; prev = f; } return n; };
  // The hold's timer (engine-proofs H1-H3): 300 at the catch, less each tick's catching frame's `decrease` (Davis's 120
  // 7, 121 7, 122 7, 123 3, used for every fighter: an estimate within a few ticks); the hold ends under 0 on 121.
  const DEC = { 120: 7, 121: 7, 122: 7, 123: 3 };
  const holdTimerAt = (tick) => { let k = tick; while (k > tick - 150) { const f = ticks.get(k - 1)?.me?.frame; if (f == null || f < 120 || f > 123) break; k--; } let timer = 300; for (let i = k; i <= tick; i++) timer -= DEC[ticks.get(i)?.me?.frame] ?? 0; return timer; };
  // What the punch under way still costs the timer: the rest of 122 and all of 123 (wait + 1 ticks each).
  const punchLeftCost = (frames, frame, waiting) => (frame === 122 ? ((frames[122].wait + 1 - (waiting ?? 0)) * 7 + (frames[123].wait + 1) * 3) : frame === 123 ? (frames[123].wait + 1 - (waiting ?? 0)) * 3 : 0);
  const episodes = new Map();
  for (const l of readFileSync(jf, 'utf8').split('\n')) {
    if (!l) continue; let j; try { j = JSON.parse(l); } catch { continue; }
    const a0 = j.arena, t0 = a0?.threats?.[0];
    if (!a0?.me || !t0 || nearTest(run, j.tick)) continue;
    const profile = profileFor(a0.me.name); if (!profile) continue;
    const mf = framesFor(a0.me.id), tf2 = framesFor(t0.id);
    const holding = mf?.[a0.me.frame]?.state === 9;
    const dizzy = tf2?.[t0.frame]?.state === 16;
    // Arenas for the synthetic dizzy moments: we stand or walk on the ground, free to act (lf2-s10 round 2, Seat A: 74
    // of 255 had us knocked down, in the air, blocking, casting or recovering).
    if (!holding && !dizzy && !(arenasByFighter.get(a0.me.name)?.length >= 40)
      && [0, 1].includes(mf?.[a0.me.frame]?.state) && (a0.me.y ?? 0) === 0 && a0.stageWidth) {
      const list = arenasByFighter.get(a0.me.name) ?? []; list.push({ ...j, run }); arenasByFighter.set(a0.me.name, list);
    }
    let a;
    try {
      resetFrameMemory();
      a = { ...a0, me: { ...a0.me, ...(holding && { holdPunches: punchesAt(j.tick) }) }, nearest: t0.gap ?? Infinity };
      const options = offer(a, profile);
      const teacher = buildAsk({ arena: a, options, profile, audience: 'teacher' }).questions.action.criteria;
      let rule = null, lab = null;
      if (holding && 'punch_held' in teacher) {
        rule = 'hold';
        const n = a.me.holdPunches;
        // The held fighter really caught (state 10) and our frame in the hold (120-123); a throw only with the timer
        // left to finish the punch under way and press it (14: two idle ticks); lf2-s10 round 2, Seat C.
        const caught = tf2?.[t0.frame]?.state === 10 && a0.me.frame >= 120 && a0.me.frame <= 123;
        const spare = holdTimerAt(j.tick) - punchLeftCost(mf, a0.me.frame, a0.me.waiting);
        lab = !caught ? { why: 'not a clean catch' }
          : n < 4 ? { label: 'punch_held', rk: 'pos' }
          : n === 4 && 'throw_forward' in teacher ? (spare >= 14 ? { label: 'throw_forward', rk: 'pos' } : { why: 'timer too short to throw' })
          : { why: `${n} punches` };
      } else if (dizzy && 'grab' in teacher) {
        rule = 'dizzy'; lab = dizzyLabel(teacher, a); if (lab.label) lab.rk = 'pos';
      } else if (FOLLOW && Object.entries(teacher).some(([k, v]) => k.startsWith('then_') && /^Another round of /.test(v))) {
        rule = 'follow'; lab = followLabel(teacher, a, buildAsk({ arena: a, options, profile, audience: 'teacher' }).state);
      }
      if (!rule) continue;
      // one row a punch count per hold, at most PER_EPISODE asks per dizzy and per follow-up window
      const ep = rule === 'hold' ? `hold@${a.me.holdPunches}` : rule === 'dizzy' ? 'dizzy' : `follow@${a0.me.frame}`;
      const last = episodes.get(ep);
      const fresh = !last || j.tick - last.tick > 20;
      const n = fresh ? 1 : last.n + 1;
      episodes.set(ep, { tick: j.tick, n });
      if (!lab?.label) { bump(report.rejected, `${rule}: ${lab?.why ?? 'no label'}`); continue; }
      if (n > (rule === 'hold' ? 1 : PER_EPISODE)) continue;
      const row = asRow({ id: `${run}/${j.tick}/${rule}`, run, a, profile, options, label: lab.label, rk: lab.rk, rule, why: lab.why, logged: j.action });
      if (!row) { bump(report.rejected, `${rule}: label not on the student menu`); continue; }
      rows.push(row); bump(report.kept, `${rule} ${a.me.name}${lab.rk === 'unlike' ? ' (unlike)' : ''}`);
      // A hold's damage comes over its punches and the throw (about 60-70 ticks): the dizzy and hold checks look 90 ahead.
      if (lab.rk === 'pos') checks[rule].push({ same: j.action === lab.label, dealt: hpAfter(j.tick, t0.slot, rule === 'follow' ? WINDOW : 90), action: j.action, label: lab.label });
    } catch (e) { bump(report.rejected, `${rule ?? 'any'}: error ${String(e.message).slice(0, 60)}`); }
  }
}

// Synthetic dizzy moments for thin fighters: their own training arenas, the enemy put into the dance of pain (frame
// 226 at the start of its 28 ticks) at swept distances and MP, on the line in front.
const dizzyBy = {};
for (const r of rows) if (r.rule === 'dizzy') bump(dizzyBy, r.character);
report.synthetic = {};
for (const [name, list] of arenasByFighter) {
  if ((dizzyBy[name] ?? 0) >= THIN) continue;
  let made = 0;
  for (const [i, j] of list.slice(0, 12).entries()) {
    for (const gap of [40, 90, 160, 260]) for (const mp of [40, 160, 320]) {
      const a0 = j.arena, me = { ...a0.me, mp }, t = { ...a0.threats[0] };
      const side = me.facing === 'right' ? 1 : -1;
      // The enemy stays on the stage (Seat C: six were put off it); its side and every gap field follow the new place.
      if (me.x + side * gap < 20 || me.x + side * gap > a0.stageWidth - 20) { bump(report.rejected, 'synthetic dizzy: off the stage'); continue; }
      Object.assign(t, { x: me.x + side * gap, z: me.z, dx: side * gap, dz: 0, dy: 0, y: 0, gap, range: gap, zGap: 0, yGap: 0, side: 'front', infront: true, aligned: true, onScreen: true,
        frame: 226, waiting: 0, doing: 'dizzy', vulnerable: true, helpless: true, xComing: 0, zSpeed: 0, xClosing: 0, zClosing: 0, fall: 60, vy: 0 });
      const a = { ...a0, me, threats: [t, ...a0.threats.slice(1)], flying: [], nearest: gap };
      try {
        resetFrameMemory();
        const profile = profileFor(name), options = offer(a, profile);
        const teacher = buildAsk({ arena: a, options, profile, audience: 'teacher' }).questions.action.criteria;
        if (!('grab' in teacher)) { bump(report.rejected, 'synthetic dizzy: no grab on menu'); continue; }
        const lab = dizzyLabel(teacher, a);
        if (!lab.label) { bump(report.rejected, `synthetic dizzy: ${lab.why}`); continue; }
        const row = asRow({ id: `${j.run}/${j.tick}/dizzy-syn-${gap}-${mp}`, run: j.run, a, profile, options, label: lab.label, rk: 'pos', rule: 'dizzy', why: lab.why, logged: null, synthetic: true });
        if (row) { rows.push(row); made++; }
      } catch (e) { bump(report.rejected, `synthetic dizzy: error ${String(e.message).slice(0, 60)}`); }
    }
    if ((dizzyBy[name] ?? 0) + made >= THIN * 2) break;
  }
  report.synthetic[name] = made;
}
for (const [rule, xs] of Object.entries(checks)) {
  const part = (f) => { const ys = xs.filter(f).map((x) => x.dealt).filter((v) => v != null); return { n: ys.length, meanEnemyHpLost45: ys.length ? +(ys.reduce((s, v) => s + v, 0) / ys.length).toFixed(1) : null }; };
  report.check[rule] = { loggedSameAsLabel: part((x) => x.same), loggedOther: part((x) => !x.same) };
  // by logged move, for the rows where the log did something else: what those moves dealt
  const by = {};
  for (const x of xs) if (x.dealt != null) { const k = `${x.label} <- logged ${x.action}`; const b = (by[k] ??= { n: 0, s: 0 }); b.n++; b.s += x.dealt; }
  report.check[rule].byPair = Object.fromEntries(Object.entries(by).filter(([, b]) => b.n >= 5).sort((p, q) => q[1].n - p[1].n).slice(0, 15).map(([k, b]) => [k, `${b.n} rows, ${(b.s / b.n).toFixed(1)} HP`]));
}
report.labels = {};
for (const r of rows) bump(report.labels, `${r.rule} ${Object.keys(r.questions.action.target)[0]}${r.rk === 'unlike' ? ' (unlike)' : ''}`);
report.rows = rows.length;
mkdirSync(OUT, { recursive: true });
writeFileSync(`${OUT}/rules.jsonl`, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
writeFileSync(`${OUT}/rules-report.json`, JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
