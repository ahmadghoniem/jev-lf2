
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { closeStopAt, reachStopAt, planAction, rollCover } from '../src/executor/actions.mjs';
import { twoBeat, pressPlan, SPECIAL_SEQUENCE } from '../src/executor/press-plan.mjs';
import { createReceipts } from '../src/executor/receipts.mjs';
import { framesFor, profileFor, profileById, index, idFor } from '../src/lf2data/tables.mjs';

const profile = profileFor('firen');
const me = { slot: 0, x: 0, z: 0, y: 0, facing: 'right', hp: 400, hpMax: 500, mp: 500, frame: 0, waiting: 0, alive: true, name: 'Firen', human: true };
const keys = { up: 'KeyI', down: 'Comma', left: 'KeyJ', right: 'KeyL', attack: 'KeyK', jump: 'Space', defend: 'Period' };
const arena = (dx) => ({ me, threats: [{ slot: 11, x: dx, z: 0, y: 0, dx, dz: 0, gap: Math.abs(dx), zGap: 0, range: Math.abs(dx), infront: dx >= 0, aligned: true }], items: [], held: null, flying: [], nearest: Math.abs(dx) });

{
  const source = readFileSync('C:/LF2-Remastered/LF2-Remastered(The Game)/resources/app/px.js', 'utf8');
  const start = source.indexOf('fg(e){if(this.r3>e');
  const end = source.indexOf('eg(e){this.P3[0]', start);
  assert.ok(start >= 0 && end > start);
  const Reader = new Function(`return class { ${source.slice(start, end)} }`)();
  const make = () => {
    const r = new Reader();
    const f = framesFor(11);
    Object.assign(r, { Dh: 2, Vh: 0, Eh: 0, wh: 1, mh: 0, Sh: 0, Fh: 0, bh: 0, yh: 0,
      u3: 0, g3: 0, f3: 0, _3: 0, c3: 0, r3: 0, l3: 0, n3: 0,
      right: 0, left: 0, ce: 0, Y0: 0, ge: 0, dh: -1, Mu: -1, Iu: 0, m3: false,
      Ts: 0, qe: 500, je: 500, U3: 0, Y3: 0, As: 0,
      e0: { id: 11, f: { 0: { Is: 240, Sn: 300, bn: 270, En: 0, Fn: 290, wn: 0, yn: 0 },
        240: { je: f[240].mp }, 270: { je: f[270].mp } } } });
    return r;
  };
  const advance = (r, pressed = []) => {
    for (const key of ['u3', 'g3', 'f3', '_3', 'c3', 'r3', 'l3', 'n3']) r[key] = Math.max(0, r[key] - 1);
    for (const key of pressed) r[key] = 5;
    for (const name of ['sg', 'hg', 'ag', 'og', 'ng', 'rg', 'lg', 'cg', 'dg']) r[name]({ Ds: 1 });
  };
  const wrong = make();
  for (let i = 0; i < 6; i++) advance(wrong);
  advance(wrong, ['c3', '_3', 'r3']);
  assert.equal(wrong.Ts, 240);
  const fixed = make();
  advance(fixed, ['c3']);
  assert.equal(fixed.Dh, 0);
  assert.equal(fixed.wh, 1);
  advance(fixed, ['_3', 'r3']);
  assert.equal(fixed.Ts, 270);
  assert.equal(fixed.je, 425);

  const FIELD = { Fa: 'Is', Ua: 'Sn', Da: 'bn', Fj: 'En', Uj: 'Fn', Dj: 'wn', ja: 'yn' };
  const STAGES = { 'right+attack': 'Dh', 'left+attack': 'Vh', 'up+attack': 'Eh', 'down+attack': 'wh',
    'right+jump': 'mh', 'left+jump': 'Sh', 'up+jump': 'Fh', 'down+jump': 'bh', 'jump+attack': 'yh' };
  const code = { [keys.defend]: 'c3', [keys.up]: 'f3', [keys.down]: '_3', [keys.right]: 'u3', [keys.left]: 'g3', [keys.jump]: 'l3', [keys.attack]: 'r3' };
  const fighter = (id) => {
    const frames = framesFor(id);
    const field = (n) => Object.fromEntries(Object.entries(FIELD).map(([c, f]) => [f, frames[n]?.transitions?.[c] ?? 0]));
    const f = { 0: field(0), 110: field(110) };
    for (const n of [0, 110]) for (const to of Object.values(frames[n]?.transitions ?? {})) f[to] ??= { je: frames[to]?.mp ?? 0 };
    const r = make();
    Object.assign(r, { Dh: 0, wh: 0, e0: { id, f }, block: 0 });
    return r;
  };
  const tick = (r, pressed) => {
    for (const key of ['u3', 'g3', 'f3', '_3', 'c3', 'r3', 'l3', 'n3']) r[key] = Math.max(0, r[key] - 1);
    for (const key of pressed) { r[key] = 5; if (key === 'l3') r.n3 = 5; }
    const before = r.Ts;
    for (const name of ['sg', 'hg', 'ag', 'og', 'ng', 'rg', 'lg', 'cg', 'dg']) r[name]({ Ds: 1 });
    if (r.Ts !== before) return r.Ts;
    if (r.Ts === 110 && --r.block <= 0) r.Ts = 0;
    else if (r.Ts === 0 && r.c3 === 5 && r.c3 > r.r3 && r.c3 > r.l3) { r.Ts = 110; r.block = 12; }
    return null;
  };
  const drive = (id, profile, action, dx, r) => {
    const snap = () => ({ ...arena(dx), me: { ...me, id, name: profile.name, frame: r.Ts,
      readers: Object.fromEntries(Object.entries(STAGES).map(([k, v]) => [k, r[v]])) } });
    const plan = planAction(action, { arena: snap(), profile, keys });
    if (!plan) return null;
    let down = [];
    for (let i = 0; i < 40; i++) {
      const out = plan.step(snap(), { down });
      const now = [...(out.hold ?? []), ...(out.tap ?? [])];
      const got = tick(r, now.filter((key) => !down.includes(key)).map((key) => code[key]).filter(Boolean));
      if (got != null) return got;
      down = now;
    }
    return null;
  };
  // Leftover direction presses (stage 1) were removed with resumeAt: typing
  // both keys at once is the only supported path besides a clean reader.
  // The simultaneous Defend+direction leftover is our own combo already held.
  const leftovers = [[], null];
  const cases = [];
  const skipped = [];
  for (const id of Object.keys(index).map(Number)) {
    const profile = profileById(id);
    const frames = framesFor(id);
    if (!profile || !frames?.[0]?.transitions) continue;
    for (const move of profile.moves ?? []) {
      if (!['Fa', 'Ua', 'Da', 'Fj', 'Uj', 'Dj'].includes(move.input)) continue;
      const want = frames[0].transitions[move.input];
      if (want == null) continue;
      const dx = [60, 120, 200, 300].find((d) => drive(id, profile, `special_${move.name}`, d, fighter(id)) === want);
      if (dx == null) { skipped.push(`${profile.name} ${move.name}`); continue; }
      for (const left of leftovers) for (const pause of [0, 3, 8, 14]) {
        const r = fighter(id);
        if (left) { tick(r, ['c3']); tick(r, []); for (const k of left) tick(r, [k]); }
        for (let i = 0; i < pause; i++) tick(r, []);
        const got = drive(id, profile, `special_${move.name}`, dx, r);
        cases.push({ ok: got === want, what: `${profile.name} ${move.name}, leftover ${left ? `D${left.join('')}` : 'none'}, pause ${pause}: got ${got}, want ${want}` });
      }
    }
  }
  const bad = cases.filter((c) => !c.ok);
  console.log(`1b) two-beat typing on the game's combo readers: ${cases.length - bad.length}/${cases.length} fire the intended special; not reached in the fixture: ${skipped.join(', ') || 'none'}`);
  assert.deepEqual(bad.map((c) => c.what), []);
  assert.ok(cases.length >= 400 && skipped.length <= 8, `${cases.length} cases, skipped ${skipped.length}`);

  // 1c) Frame-110 one-tick rule across every fighter's 3-key specials: only Woody's Uj and Dj fall under it.
  const oneTick = [];
  for (const row of index) {
    if (row.type !== 0) continue;
    const profile = profileById(row.id);
    if (!profile) continue;
    for (const move of profile.moves ?? []) {
      if (!['Fa', 'Ua', 'Da', 'Fj', 'Uj', 'Dj'].includes(move.input)) continue;
      if (!twoBeat(SPECIAL_SEQUENCE[move.input], 3, row.id)) oneTick.push(`${profile.name} ${move.input}`);
    }
  }
  assert.deepEqual(oneTick, ['Woody Uj', 'Woody Dj']);
  assert.deepEqual(pressPlan(SPECIAL_SEQUENCE.Uj, 3, 10).groups, [['defend', 'up', 'jump']]);
  assert.deepEqual(pressPlan(SPECIAL_SEQUENCE.Dj, 3, 10).groups, [['defend', 'down', 'jump']]);
  assert.deepEqual(pressPlan(SPECIAL_SEQUENCE.Fa, 3, 10).groups, [['defend', 'forward'], ['attack']]);

  // 1d) Woody's teleports on the extracted readers: fire from standing (0, 2) and walking (6)
  // in one tick without ever entering frame 110; check leftover half-typed combos.
  const woody = profileFor('woody');
  const woodyFrames = framesFor(10);
  const woodyReader = (startFrame = 0) => {
    const field = (n) => Object.fromEntries(Object.entries(FIELD).map(([c, f]) => [f, woodyFrames[n]?.transitions?.[c] ?? 0]));
    const f = {};
    for (const n of [0, 1, 2, 3, 4, 5, 6, 7, 8, 110]) {
      f[n] = field(n);
      for (const to of Object.values(woodyFrames[n]?.transitions ?? {})) f[to] ??= { je: woodyFrames[to]?.mp ?? 0 };
    }
    const r = make();
    Object.assign(r, { Dh: 0, wh: 0, Ts: startFrame, e0: { id: 10, f }, block: 0 });
    return r;
  };
  const tickWalk = (r, pressed, held = []) => {
    for (const key of ['u3', 'g3', 'f3', '_3', 'c3', 'r3', 'l3', 'n3']) r[key] = Math.max(0, r[key] - 1);
    for (const key of pressed) { r[key] = 5; if (key === 'l3') r.n3 = 5; }
    const before = r.Ts;
    for (const name of ['sg', 'hg', 'ag', 'og', 'ng', 'rg', 'lg', 'cg', 'dg']) r[name]({ Ds: 1 });
    if (r.Ts !== before) return r.Ts;
    const dir = (ks) => ks.some((k) => ['u3', 'g3', 'f3', '_3'].includes(k));
    if (r.Ts === 110) { if (--r.block <= 0) r.Ts = 0; }
    else if (r.Ts === 0 && r.c3 === 5 && r.c3 > r.r3 && r.c3 > r.l3) { r.Ts = 110; r.block = 12; }
    else if (r.Ts >= 5 && r.Ts <= 8 && !dir(held) && !dir(pressed)) r.Ts = 0;
    else if (r.Ts >= 0 && r.Ts <= 4 && (dir(pressed) || dir(held))) r.Ts = 5;
    return null;
  };
  const driveWoody = (action, r, initDown = []) => {
    const snap = () => ({ ...arena(200), me: { ...me, id: 10, name: 'Woody', frame: r.Ts,
      readers: Object.fromEntries(Object.entries(STAGES).map(([k, v]) => [k, r[v]])) } });
    const plan = planAction(action, { arena: snap(), profile: woody, keys });
    let down = [...initDown];
    let entered110 = false;
    for (let i = 0; i < 40; i++) {
      const out = plan.step(snap(), { down });
      const now = [...(out.hold ?? []), ...(out.tap ?? [])];
      const got = tickWalk(r, now.filter((k) => !down.includes(k)).map((k) => code[k]).filter(Boolean),
        now.map((k) => code[k]).filter(Boolean));
      if (r.Ts === 110) entered110 = true;
      if (got != null) return { got, entered110 };
      down = now;
    }
    return { got: null, entered110 };
  };
  for (const [action, want] of [['special_teleport_to_enemy', 275], ['special_teleport_to_friend', 290]]) {
    for (const [frame, initDown] of [[0, []], [2, []], [6, [keys.right]]]) {
      const res = driveWoody(action, woodyReader(frame), initDown);
      assert.equal(res.got, want, `${action} from frame ${frame} must fire ${want}`);
      assert.equal(res.entered110, false, `${action} from frame ${frame} must not enter frame 110`);
    }
  }
  const allLeftovers = [null, [], ['u3'], ['g3'], ['f3'], ['_3']];
  let standWrong = 0, walkWrong = 0;
  for (const [action, want] of [['special_teleport_to_enemy', 275], ['special_teleport_to_friend', 290]]) {
    for (const left of allLeftovers) for (const pause of [0, 3, 8, 14]) {
      const rs = woodyReader(0);
      if (left) { tickWalk(rs, ['c3']); tickWalk(rs, []); for (const k of left) tickWalk(rs, [k]); }
      for (let i = 0; i < pause; i++) tickWalk(rs, []);
      if (driveWoody(action, rs).got !== want) standWrong++;

      const rw = woodyReader(0);
      if (left) { tickWalk(rw, ['c3']); tickWalk(rw, []); for (const k of left) tickWalk(rw, [k]); }
      for (let i = 0; i < pause; i++) tickWalk(rw, []);
      rw.Ts = 6; rw.block = 0;
      if (driveWoody(action, rw, [keys.right]).got !== want) walkWrong++;
    }
  }
  console.log(`1d) Woody one-tick teleports on extracted readers: standing ${48 - standWrong}/48 right, walking ${48 - walkWrong}/48 right (${walkWrong}/40 leftover wrong fires)`);
  assert.equal(standWrong, 0, 'standing depth step clears every leftover before Woody teleports');
  assert.equal(walkWrong, 20, 'walking one-tick press hits the expected 20/40 earlier-reader leftover wrong fires');
}

{
  const woody = profileFor('woody');
  const at = (frame, readers = {}) => ({ ...arena(200), me: { ...me, id: 10, name: 'Woody', frame, readers } });
  const p = planAction('special_teleport_to_enemy', { arena: at(0), profile: woody, keys });
  const stepOut = p.step(at(0), { down: [] });
  assert.deepEqual(stepOut.tap, [keys.down]);
  assert.equal(p.busy(), true);
  assert.equal(p.step(at(0), { down: [keys.down] }).tap, undefined);
  const fire = p.step(at(0), { down: [] });
  assert.deepEqual(fire.tap, [keys.defend, keys.up, keys.jump]);
  assert.equal(fire.trigger, keys.jump);
  const receipt = createReceipts().step({ action: 'special_teleport_to_enemy', by: 'model', fresh: true, keys: fire.tap });
  assert.equal(receipt.exec.action, 'special_teleport_to_enemy');
  assert.deepEqual(receipt.pressed, [keys.defend, keys.up, keys.jump]);
  p.step(at(0), { down: [] });
  assert.equal(p.busy(), false);

  const ready = planAction('special_teleport_to_enemy', { arena: at(0, { 'up+jump': 2 }), profile: woody, keys });
  assert.deepEqual(ready.step(at(0, { 'up+jump': 2 }), { down: [] }).tap, [keys.jump]);
  const half = planAction('special_teleport_to_enemy', { arena: at(0, { 'up+jump': 1 }), profile: woody, keys });
  assert.deepEqual(half.step(at(0, { 'up+jump': 1 }), { down: [] }).tap, [keys.down]);
  assert.deepEqual(half.step(at(0, { 'up+jump': 1 }), { down: [] }).tap, [keys.defend, keys.up, keys.jump]);

  // From block frame 110, Woody's teleport waits for frame 0 instead of re-pressing Defend.
  const fromBlk = planAction('special_teleport_to_enemy', { arena: at(110), profile: woody, keys });
  assert.equal(fromBlk.step(at(110), { down: [] }).tap, undefined);
  // Follow-up from jump frame 212 types all three keys in one tick too.
  const airTele = planAction('then_teleport_to_enemy', { arena: at(212), profile: woody, keys });
  assert.deepEqual(airTele.step(at(212), { down: [] }).tap, [keys.defend, keys.up, keys.jump]);

  // Specials frame 110 takes (Woody's energy_ball, Fa) stay two-beat, including stage-1 retype and from block.
  const halfFa = planAction('special_energy_ball', { arena: at(0, { 'right+attack': 1 }), profile: woody, keys });
  assert.deepEqual(halfFa.step(at(0, { 'right+attack': 1 }), { down: [] }).tap, [keys.defend, keys.right]);
  const block = planAction('special_energy_ball', { arena: at(110), profile: woody, keys });
  assert.deepEqual(block.step(at(110), { down: [keys.defend] }).hold, []);
  assert.deepEqual(block.step(at(110), { down: [] }).tap, [keys.defend, keys.right]);
  // The entry key follows Defend+direction one tick later (two-beat, 12-08).
  assert.deepEqual(block.step(at(110, { 'right+attack': 2 }), { down: [] }).tap, [keys.attack]);

  // Out of a block with the enemy behind (clip 9.1, 12-26): turn on 110, not on 111, then type the move. In front it
  // starts at once, and a Defend+forward combo is typed toward him with no separate turn.
  const away = (frame, facing) => { const a = at(frame); return { ...a, me: { ...a.me, facing } }; };
  const front = at(110).threats[0].infront ?? true;
  assert.ok(front, 'the fixture enemy is in front');
  const behind = (frame) => { const a = away(frame, 'left'); return { ...a, threats: [{ ...a.threats[0], infront: false }] }; };
  const kick = planAction('special_turning_kick', { arena: behind(111), profile: woody, keys });
  assert.equal(kick.step(behind(111), { down: [] }).tap, undefined);
  assert.deepEqual(kick.step(behind(110), { down: [] }).tap, [keys.right]);
  assert.ok(kick.step(at(110), { down: [] }).tap.includes(keys.defend), 'then the move');
  const atOnce = planAction('special_turning_kick', { arena: at(110), profile: woody, keys });
  assert.ok(atOnce.step(at(110), { down: [] }).tap.includes(keys.defend), 'no wait with the enemy in front');
  const ball = planAction('special_energy_ball', { arena: behind(110), profile: woody, keys });
  assert.deepEqual(ball.step(behind(110), { down: [] }).tap, [keys.defend, keys.right]);
}

{
  const freeze = profileFor('freeze');
  for (const speed of [0, 1]) for (const z of [4, 5, 9, 10, 13, 14]) {
    const a = { ...arena(150), me: { ...me, id: 8, name: 'Freeze' },
      threats: [{ ...arena(150).threats[0], z, dz: z, zGap: z, zSpeed: speed, doing: 'neutral' }] };
    const cast = planAction('special_icicle', { arena: a, profile: freeze, keys });
    const result = cast.step(a, { down: [] });
    // Off the line (over 13), the line hold steps down onto his line (owner 12-13, as on 12-05) instead of typing.
    if (z <= 13) assert.deepEqual(result.tap, [keys.defend, keys.right]);
    else assert.deepEqual(result.hold, [keys.down]);
    for (let tick = 1; tick < 12; tick++) {
      assert.deepEqual(cast.step(a, { down: [] }).hold, z <= 13 ? [] : [keys.down]);
    }
    for (const [name, id, action, expected] of [
      ['John', 2, 'special_energy_shield', [keys.defend, keys.right]],
      ['Dennis', 9, 'special_chasing_ball', [keys.defend, keys.up]],
    ]) {
      const control = { ...a, me: { ...a.me, id, name } };
      const cast = planAction(action, { arena: control, profile: profileFor(name), keys });
      assert.deepEqual(cast.step(control, { down: [] }).tap, expected);
      for (let tick = 1; tick < 12; tick++) assert.deepEqual(cast.step(control, { down: [] }).hold, []);
    }
  }
}

{
  const { doing } = await import('../src/state/arena.mjs');
  const woody = profileFor('woody');
  const at = (frame) => ({ ...arena(200), me: { ...me, id: 10, name: 'Woody', frame } });
  const classify = (out) => {
    const tap = out.tap ?? [];
    if (!tap.length) return 'wait';
    if (tap.includes(keys.defend)) return 'press';
    if (tap.includes(keys.up) || tap.includes(keys.down)) return 'step';
    return 'other';
  };
  const twoSteps = (name, frame) => {
    const plan = planAction(name, { arena: at(frame), profile: woody, keys });
    return [classify(plan.step(at(frame), { down: [] })), classify(plan.step(at(frame), { down: [] }))].join('->');
  };
  const tele = [6, 2, 0].map((f) => twoSteps('special_teleport_to_enemy', f));
  const ball = classify(planAction('special_energy_ball', { arena: at(111), profile: woody, keys }).step(at(111), { down: [] }));
  const mid = [282, 283].map((frame) => doing({ id: 10, frame, waiting: 0, slot: 'mid' }));
  console.log(`11) teleport walking(6), standing(2), standing(0): ${tele.join(' | ')}; ball from 111: ${ball}; frames 282, 283: ${mid.join(' ')}`);
  // Frame 110 does not take Uj, so teleport stays one-tick with comboReady prep.
  assert.deepStrictEqual(tele, ['wait->wait', 'step->wait', 'step->press']);
  assert.strictEqual(ball, 'press');
  assert.ok(mid.every((m) => m !== 'neutral'), `mid-teleport must not read neutral: ${mid.join(' ')}`);
}

{
  const john = profileFor('john');
  const at = (dx, dz = 0) => { const a = arena(dx); a.threats[0] = { ...a.threats[0], dz, z: dz, zGap: Math.abs(dz), aligned: !dz };
    return { ...a, me: { ...me, id: 2, name: 'John', frame: 0 } }; };
  const walkIn = [[260, 0], [340, 0], [260, 40]].map(([dx, dz]) => {
    const plan = planAction('special_energy_shield', { arena: at(dx, dz), profile: john, keys });
    let walked = 0, pressed = false;
    for (let i = 0; i < 8 && !pressed; i++) {
      const out = plan.step(at(dx, dz), { down: [] });
      if ((out.tap ?? []).includes(keys.defend)) { pressed = true; continue; }
      if ([...(out.hold ?? []), ...(out.tap ?? [])].some((k) => [keys.left, keys.right, keys.up, keys.down].includes(k))) walked++;
    }
    return { dx: `${dx}${dz ? ` (${dz} off)` : ''}`, walked, pressed };
  });
  console.log(`15) force field at gaps 260, 340, 260 and 40 off: ${walkIn.map((w) => `${w.dx}: ${w.walked} steps, ${w.pressed ? 'cast' : 'not cast'}`).join('; ')} (expect 0 steps, cast)`);
  assert.ok(walkIn.every((w) => w.walked === 0 && w.pressed), 'the force field walks in or is not cast');
  // 15b) cast with the enemy lying down or off screen (the owner, 12-11: his shots can still be in the air).
  const lyingOff = [{ doing: 'knocked_down' }, { onScreen: false }].map((extra) => {
    const a = at(260); a.threats[0] = { ...a.threats[0], ...extra };
    const plan = planAction('special_energy_shield', { arena: a, profile: john, keys });
    for (let i = 0; i < 8; i++) if ((plan.step(a, { down: [] }).tap ?? []).includes(keys.defend)) return true;
    return false;
  });
  assert.deepStrictEqual(lyingOff, [true, true], 'the force field is cast with the enemy lying down or off screen');
  const pend = planAction('special_energy_shield', { arena: at(260), profile: john, keys });
  assert.ok(pend.pending(), 'a special plan is pending before its first key');
  for (let i = 0; i < 8 && pend.pending(); i++) pend.step(at(260), { down: [] });
  assert.ok(!pend.pending(), 'a special plan stops pending once a key went out');
}

{
  const { incoming } = await import('../src/executor/reflex.mjs');
  const { semanticState } = await import('../src/state/arena.mjs');
  const run = (dx) => ({ ...arena(dx), allies: [], energy: [], threats: [{ slot: 11, id: 7, name: 'Firen', frame: 257, waiting: 0, x: dx, z: 0, y: 0, dx, dz: 0,
    gap: Math.abs(dx), zGap: 0, dy: 0, range: Math.abs(dx), facing: 'left', infront: true, aligned: true, doing: 'attacking', hp: 500, hpMax: 500 }] });
  const far = incoming(run(250), { within: 30 }), near = incoming(run(40), { within: 12 });
  let effect = null;
  try { effect = semanticState({ arena: run(250), profile }).threats?.[0]?.takes_effect_in ?? null; } catch (e) { effect = `error ${e.stack.split("\n").slice(0, 3).join(" | ")}`; }
  console.log(`16) fire run at 250: incoming ${far?.ticks} ticks (carried ${!!far?.carried}), takes_effect_in ${effect}; at 40: ${near?.ticks} ticks (expect about 20-22 twice; 0)`);
  assert.ok(far?.carried && far.ticks >= 15 && far.ticks <= 25, 'the fire run at 250 reads as a contact window');
  assert.strictEqual(near?.ticks, 0);
  assert.ok(typeof effect === 'number' && Math.abs(effect - far.ticks) <= 1, `takes_effect_in agrees: ${effect}`);
  const both = [40, 60, 100, 250].map((dx) => {
    const w = incoming(run(dx), { within: 40 })?.ticks ?? null;
    const s = semanticState({ arena: run(dx), profile }).threats?.[0]?.takes_effect_in ?? null;
    return `${dx}: ${w}/${s}`;
  });
  console.log(`16b) fire run, warning/takes_effect_in: ${both.join(', ')} (expect each pair equal)`);
  assert.ok(both.every((b) => { const [w, s] = b.split(': ')[1].split('/'); return w === s; }), both.join(', '));
}

{
  const { gripOptions } = await import('../src/state/options.mjs');
  const { framesFor, headerFor } = await import('../src/lf2data/tables.mjs');
  const keysOf = (o) => Object.keys(o).filter((k) => k !== 'punch_held').sort().join(',') || '-';
  const davis = framesFor(11);
  const early5 = keysOf(gripOptions(davis, headerFor('Davis'), 1, { frame: 121, punches: 5, timer: 30 }));
  const slow4 = keysOf(gripOptions(davis, headerFor('Davis'), 1, { frame: 121, punches: 4, timer: 5 }));
  const count5 = keysOf(gripOptions(davis, headerFor('Davis'), 1, { frame: 121, punches: 5 }));
  const rudolfId = 5;
  const rudolf = framesFor(rudolfId);
  const held = profileFor('henry');
  const turnLive = keysOf(gripOptions(rudolf, headerFor('Rudolf'), 1, { frame: 121, punches: 5, timer: 40, mp: 500, me: profileFor('rudolf'), held }));
  const turnLate = keysOf(gripOptions(rudolf, headerFor('Rudolf'), 1, { frame: 121, punches: 3, timer: 10, mp: 500, me: profileFor('rudolf'), held }));
  const turnOver = keysOf(gripOptions(rudolf, headerFor('Rudolf'), 1, { frame: 121, punches: 3, timer: 5, mp: 500, me: profileFor('rudolf'), held }));
  console.log(`17) hold: early 5th (timer 30) ${early5}; slow 4th (timer 5) ${slow4}; 5 punches, no timer ${count5};`
    + ` Rudolf timer 40 ${turnLive}; timer 10 ${turnLate}; timer 5 ${turnOver}`);
  assert.ok(early5.includes('throw_forward') && slow4 === '-' && count5 === '-');
  assert.ok(turnLive.includes('turn_into_held'));
  assert.ok(turnLate.includes('turn_into_held') && turnLate.includes('throw_forward'), 'the transform stays up as long as a throw does');
  assert.strictEqual(turnOver, '-', 'neither is offered once the game would let go first');
}

{
  const { aimedArena } = await import('../src/executor/steer.mjs');
  const a = { me: { ...me, id: 7, name: 'Firen', frame: 0, z: 0 }, threats: [{ slot: 12, dz: -40, z: -40, gap: 120 }, { slot: 11, dz: 40, z: 40, gap: 200 }] };
  const order = aimedArena(a, 11).threats.map((t) => t.slot).join(',');
  console.log(`19b) threats as the plan reads them, aimed at slot 11: ${order} (expect 11,12)`);
  assert.strictEqual(order, '11,12');
  assert.deepEqual(aimedArena({ ...a, threats: [a.threats[0]] }, 11).threats, [],
    'a disappeared pinned target leaves no replacement for the current pick');
}

{
  const freeze = profileFor('freeze');
  const at = (held) => ({ ...arena(75), held, me: { ...me, id: 8, name: 'Freeze', frame: 0 } });
  const first = (held) => { const out = planAction('punch', { arena: at(held), profile: freeze, keys }).step(at(held), { down: [] });
    return (out.tap ?? []).includes(keys.attack) ? 'swing' : (out.hold ?? []).some((k) => k === keys.left || k === keys.right) ? 'walk' : 'other'; };
  const sword = first({ id: 213, name: 'ice_sword' }), bare = first(null);
  assert.deepStrictEqual([sword, bare], ['swing', 'swing'], 'the chosen punch swings with either reach');
}
{
  const davis = profileFor('Davis');
  const farDavis = { ...arena(150), me: { ...me, id: 11, name: 'Davis' } };
  const punch150 = planAction('punch', { arena: farDavis, profile: davis, keys }).step(farDavis, { down: [] });
  assert.deepStrictEqual(punch150.hold, [], '150-unit punch has no walk-in keys');
  assert.deepStrictEqual(punch150.tap, [keys.attack], '150-unit punch swings from where it stands');

  const run50Plan = planAction('run_attack', { arena: { ...arena(50), me: { ...me, id: 11, name: 'Davis' } }, profile: davis, keys });
  assert.equal(run50Plan.as, undefined, 'run_attack at gap 50 no longer rewrites to punch');
  const run50Step = run50Plan.step({ ...arena(50), me: { ...me, id: 11, name: 'Davis' } }, { down: [] });
  assert.ok(!(run50Step.tap ?? []).includes(keys.attack), 'run_attack at gap 50 starts a run, not a punch');
  assert.equal(run50Step.run, keys.right);

  const linePlan = planAction('line_up', {
    arena: { me: { ...me, id: 10, name: 'Woody', x: 762, z: 369 },
      threats: [{ slot: 11, x: 818, z: 448, y: 0, dx: 56, dz: 79, gap: 56, zGap: 79, range: Math.hypot(56, 79), infront: true, aligned: false }],
      items: [], held: null, flying: [] },
    profile: profileFor('Woody'), keys,
  });
  assert.deepStrictEqual(linePlan.step({ me: { ...me, id: 10, name: 'Woody', x: 762, z: 369 },
    threats: [{ slot: 11, x: 818, z: 448, y: 0, dx: 56, dz: 79, gap: 56, zGap: 79, range: Math.hypot(56, 79), infront: true, aligned: false }],
    items: [], held: null, flying: [] }, { down: [] }).hold, [keys.down]);

  const jumpEnemy = { slot: 11, id: 9, name: 'Dennis', frame: 212, x: 100, z: 0, y: -50, vy: 0, dx: 100, dz: 0, dy: -50,
    gap: 100, zGap: 0, yGap: 50, range: 100, infront: true, aligned: true, doing: 'in_the_air' };
  const tigerStep = planAction('special_tiger_dash', {
    arena: { me: { ...me, id: 10, name: 'Woody' }, threats: [jumpEnemy], items: [], held: null, flying: [] },
    profile: profileFor('Woody'), keys,
  }).step({ me: { ...me, id: 10, name: 'Woody' }, threats: [jumpEnemy], items: [], held: null, flying: [] }, { down: [] });
  assert.deepStrictEqual(tigerStep.tap, [keys.defend, keys.right], 'tiger_dash fires at jumping enemy at once');
  const dragonStep = planAction('special_dragon_punch', {
    arena: { me: { ...me, id: 11, name: 'Davis' }, threats: [jumpEnemy], items: [], held: null, flying: [] },
    profile: davis, keys,
  }).step({ me: { ...me, id: 11, name: 'Davis' }, threats: [jumpEnemy], items: [], held: null, flying: [] }, { down: [] });
  assert.deepStrictEqual(dragonStep.tap, [keys.defend, keys.up], 'dragon_punch fires at jumping enemy at once');

  // 1. Off-line held charges start in aimedAttack (gap 250, dz 30)
  for (const [name, id, action] of [['Firen', 7, 'special_fire_run'], ['Dennis', 9, 'special_whirlwind_kick']]) {
    const aOff = {
      me: { ...me, id, name, frame: 0 },
      threats: [{ slot: 11, x: 250, z: 30, y: 0, dx: 250, dz: 30, gap: 250, zGap: 30, range: Math.hypot(250, 30), infront: true, aligned: false }],
      items: [], held: null, flying: [],
    };
    const s = planAction(action, { arena: aOff, profile: profileFor(name), keys }).step(aOff, { down: [] });
    assert.deepStrictEqual(s.tap, [keys.defend, keys.right], `${action} starts off-line at dz 30`);
  }

  // 3. Wide-area moves fire in aimedAttack inside their hitboxes
  const henryOff = {
    me: { ...me, id: 4, name: 'Henry', frame: 0 },
    threats: [{ slot: 11, x: 60, z: 50, y: 0, dx: 60, dz: 50, gap: 60, zGap: 50, range: Math.hypot(60, 50), infront: true, aligned: false }],
    items: [], held: null, flying: [],
  };
  assert.deepStrictEqual(
    planAction('special_sonata_of_the_death', { arena: henryOff, profile: profileFor('Henry'), keys }).step(henryOff, { down: [] }).tap,
    [keys.defend, keys.up], 'sonata_of_the_death fires at gap 60, dz 50',
  );
  const firenOff = {
    me: { ...me, id: 7, name: 'Firen', frame: 0 },
    threats: [{ slot: 11, x: 60, z: 25, y: 0, dx: 60, dz: 25, gap: 60, zGap: 25, range: Math.hypot(60, 25), infront: true, aligned: false }],
    items: [], held: null, flying: [],
  };
  assert.deepStrictEqual(
    planAction('special_explosion', { arena: firenOff, profile: profileFor('Firen'), keys }).step(firenOff, { down: [] }).tap,
    [keys.defend, keys.up], 'explosion fires at gap 60, dz 25',
  );
  const freezeOff = {
    me: { ...me, id: 8, name: 'Freeze', frame: 0 },
    threats: [{ slot: 11, x: 100, z: 20, y: 0, dx: 100, dz: 20, gap: 100, zGap: 20, range: Math.hypot(100, 20), infront: true, aligned: false }],
    items: [], held: null, flying: [],
  };
  assert.deepStrictEqual(
    planAction('special_whirlwind', { arena: freezeOff, profile: profileFor('Freeze'), keys }).step(freezeOff, { down: [] }).tap,
    [keys.defend, keys.up], 'whirlwind fires at gap 100, dz 20',
  );

  // An interceptor passing inside or outside contact does not change the chosen combo.
  const ball178 = { slot: 51, id: 207, name: 'davis_ball', energy: true, frame: 0, x: 178, z: 0, dx: 178, dz: 0,
    range: 178, speed: 14, infront: true, hostile: true, closing: true };
  const aDragonBall = { me: { ...me, id: 11, name: 'Davis', frame: 0 }, threats: arena(300).threats, items: [], held: null, flying: [ball178] };
  assert.deepStrictEqual(
    planAction('special_dragon_punch', { arena: aDragonBall, profile: davis, keys }).step(aDragonBall, { down: [] }).tap,
    [keys.defend, keys.up], 'dragon_punch intercepts projected ball at dist 136 (contact)',
  );
  const ballPast = { ...ball178, x: 180, dx: 180, range: 180 };
  const aDragonPast = { ...aDragonBall, flying: [ballPast] };
  assert.deepStrictEqual(
    planAction('special_dragon_punch', { arena: aDragonPast, profile: davis, keys }).step(aDragonPast, { down: [] }).tap,
    [keys.defend, keys.up], 'dragon_punch starts past contact',
  );
  const ball120 = { ...ball178, x: 120, dx: 120, range: 120 };
  for (const [name, id, action, expected] of [
    ['Firen', 7, 'special_inferno', [keys.defend, keys.down]],
  ]) {
    const aBall = { me: { ...me, id, name, frame: 0 }, threats: arena(300).threats, items: [], held: null, flying: [ball120] };
    assert.deepStrictEqual(
      planAction(action, { arena: aBall, profile: profileFor(name), keys }).step(aBall, { down: [] }).tap,
      expected, `${action} fires to intercept ball at range 120`,
    );
  }
  // The game resolves which objects the whirlwind affects.
  const freezeBall = { me: { ...me, id: 8, name: 'Freeze', frame: 0 }, threats: arena(300).threats, items: [], held: null, flying: [ball120] };
  assert.deepStrictEqual(planAction('special_whirlwind', { arena: freezeBall, profile: profileFor('Freeze'), keys }).step(freezeBall, { down: [] }).tap,
    [keys.defend, keys.up], 'whirlwind is typed even outside fighter contact');

}
{
  const firen = profileFor('Firen');
  const setup = (gap, dz = 30) => {
    const a = arena(gap);
    return { ...a, me: { ...me, id: 7, x: 900 },
      threats: a.threats.map((t) => ({ ...t, id: 11, frame: 0, x: 900 + gap, z: dz, dz, zGap: Math.abs(dz) })),
      stageWidth: 1800 };
  };
  const onFrame = (a, frame) => ({ ...a, me: { ...a.me, frame } });
  const pick = (name, a) => planAction(name, { arena: a, profile: firen, keys });
  const far = setup(450);
  const near = setup(24, 0); // on his line: the run steers first when off it (12-13)
  const ball = { slot: 51, id: 207, frame: 0, energy: true, hostile: true, closing: true,
    range: 260, speed: 14, dz: 0, infront: true };
  const moving = (a) => ({ ...onFrame(a, 9), energy: [ball] });
  for (const [name, dir] of [['run_in', keys.right], ['run_out', keys.left]]) {
    const plan = pick(name, near);
    assert.deepEqual(plan.step(near), { hold: [dir], run: dir }, `${name} starts even at the old stop`);
    for (let n = 0; n < 20; n++) {
      assert.deepEqual(plan.step(moving(near)), { hold: [dir] }, `${name} stays straight and keeps running`);
    }
    const x = dir === keys.left ? 0 : near.stageWidth;
    assert.deepEqual(plan.step({ ...moving(near), me: { ...moving(near).me, x } }), { hold: [] },
      `${name} releases at the stage edge`);
  }
  const edge = { ...near, me: { ...near.me, x: 0 } };
  assert.equal(pick('run_out', edge).step(edge).run, keys.left, 'an edge pick still types the run first');
  const blockedRun = pick('run_out', near);
  blockedRun.step(near);
  assert.deepEqual(blockedRun.step({ ...moving(near), walls: [{ dx: -26, dz: 0, half: 14, zHalf: 10 }] }),
    { hold: [] }, 'the wall stops the run even when the wall is on the other side from the enemy');

  const run = pick('run_attack', far);
  assert.deepEqual(run.step(far), { hold: [keys.right], run: keys.right });
  // 12-13 (the owner: steering "needs to be brought back as well"): off his line the run steers onto it first.
  assert.deepEqual(run.step(onFrame(far, 9)), { hold: [keys.right, keys.down] },
    'running attack steers onto the target line before it strikes');
  const dash = pick('dash_attack', near);
  assert.deepEqual(dash.step(near), { hold: [keys.right], run: keys.right });
  assert.deepEqual(dash.step(onFrame(near, 9)), { hold: [keys.right], tap: [keys.jump] },
    'a close dash does not become a running attack');
  assert.deepEqual(dash.step({ ...onFrame(near, 213), threats: [] }), { hold: [], tap: [keys.attack] },
    'dash attacks even after the target disappears');
  const failed = pick('dash_attack', near);
  failed.step(near);
  const running = onFrame(near, 9);
  failed.step(running);
  for (let n = 0; n < 4; n++) assert.deepEqual(failed.step(running), { hold: [keys.right] });
  assert.deepEqual(failed.step(running), { hold: [] }, 'a dash that never starts releases the keys');
  assert.equal(failed.busy(), false);
}

{
  const base = arena(100);
  const start = { ...base, me: { ...me, id: 7 } };
  const airborne = { ...start, me: { ...start.me, frame: 212 },
    threats: [{ ...base.threats[0], x: -80, infront: false }] };
  for (const [pick, direction] of [['jump_back', [keys.left]], ['jump_up', []], ['jump_over', [keys.right]]]) {
    const jump = planAction(pick, { arena: start, profile, keys });
    assert.deepEqual(jump.step(start), { hold: direction, tap: [keys.jump] });
    for (let n = 0; n < 7; n++) assert.deepEqual(jump.step(airborne), { hold: direction });
    for (let n = 0; n < 7; n++) assert.deepEqual(jump.step(airborne), { hold: [] }, `${pick} leaves air facing alone`);
  }
}

// 12-12 (council lf2-offscreen D1): a shot picked at an enemy off the camera is typed like any other; Firen's fire ball
// at a Henry 600 away and off screen starts with Defend+direction on the first tick.
{
  const firen = profileFor('firen');
  const far = arena(600);
  const off = { ...far, me: { ...me, id: 7, name: 'Firen', frame: 0 }, threats: far.threats.map((t) => ({ ...t, onScreen: false })) };
  const p = planAction('special_fire_ball', { arena: off, profile: firen, keys });
  const first = p.step(off, { down: [] });
  assert.ok(first.tap?.includes(keys.defend), `fire ball at an off-screen enemy is typed: ${JSON.stringify(first)}`);
  console.log('12-12 off-screen shot is typed: ok');
}

{
  const henry = profileFor('Henry');
  const far = arena(900);
  const setup = { ...far, me: { ...me, id: 4, name: 'Henry' },
    threats: far.threats.map((t) => ({ ...t, z: 120, dz: 120, zGap: 120 })) };
  const pick = (name) => planAction(name, { arena: setup, profile: henry, keys });
  // Line hold back (the owner, 12-13): 120 off the line, nothing is typed; on the line, from any distance, it is.
  const onLine = { ...setup, threats: setup.threats.map((t) => ({ ...t, z: 0, dz: 0, zGap: 0 })) };
  for (const name of ['shoot', 'punch', 'jump_attack', 'special_sonata_of_the_death']) {
    assert.ok(!pick(name).step(setup).tap?.length, `${name} waits while the enemy is 120 off the line`);
  }
  assert.deepEqual(pick('shoot').step(onLine).tap, [keys.attack], 'shot fires on the line outside its reach');
  const lift = pick('special_sonata_of_the_death');
  assert.deepEqual(lift.step(onLine).tap, [keys.defend, keys.up], 'contact lift types outside its box on the line');
  assert.deepEqual(lift.step(onLine).tap, [keys.jump]);

  const jump = pick('jump_attack');
  assert.deepEqual(jump.step(onLine).tap, [keys.jump], 'ranged jump starts on the line');
  const airborne = { ...onLine, me: { ...onLine.me, frame: 212 } };
  for (let i = 0; i < 4; i++) assert.deepEqual(jump.step(airborne), { hold: [] });
  assert.deepEqual(jump.step(airborne).tap, [keys.attack], 'the chosen jump attack fires airborne, 5 ticks after Jump (L19)');

  const down = { ...onLine, threats: onLine.threats.map((t) => ({ ...t, doing: 'knocked_down' })) };
  for (const name of ['shoot', 'punch', 'jump_attack', 'special_sonata_of_the_death']) {
    const plan = pick(name);
    assert.deepEqual(plan.step(down), { hold: [] }, `${name} waits if the target goes down before the first key`);
    assert.ok(plan.step(onLine).tap?.length, `${name} starts when the target gets back up`);
  }
}

{
  const live = { ...arena(8), me: { ...me, id: 7 },
    threats: [{ ...arena(8).threats[0], id: 11, name: 'Davis', frame: 0, z: 4, dz: 4, zGap: 4 }] };
  const ahead = { ...live, threats: live.threats.map((t) => ({ ...t, helpless: true })) };
  assert.equal(closeStopAt(profile, live.me, live.threats[0]), closeStopAt(profile, live.me, ahead.threats[0]),
    'the same close stop applies when the target is helpless');
  // L1 (12-19): with the MP for the cheapest ranged move it stops at shooting range; without, just outside the enemy's
  // punch reach.
  for (const name of ['Freeze', 'Davis', 'Louis', 'Deep']) {
    const p = profileFor(name);
    const rich = closeStopAt(p, { ...live.me, mp: 500 }, live.threats[0]);
    const poor = closeStopAt(p, { ...live.me, mp: 0 }, live.threats[0]);
    assert.ok(rich >= poor, `${name}: the stop with MP (${rich}) is not closer than without (${poor})`);
    assert.equal(reachStopAt(p, { ...live.me, mp: 0 }, live.threats[0]), poor, `${name}: without MP it stops just outside the enemy's punch reach`);
    assert.equal(reachStopAt(p, { ...live.me, mp: 500 }, live.threats[0]), null, `${name}: with MP there is no punch-reach stop`);
  }
  assert.deepEqual(planAction('close_in', { arena: live, profile, keys }).step(live).hold, [keys.down],
    'close in inside punch reach holds depth without an overlap backstep');
  const level = { ...live, threats: live.threats.map((t) => ({ ...t, z: 3 })) };
  assert.deepEqual(planAction('close_in', { arena: level, profile, keys }).step(level).hold, [],
    'close in keeps its 3-pixel depth dead zone and punch stop');
}

{
  // Steering onto the enemy's line (the owner, 12-13: "this needs to be brought back as well"; as on 12-05).
  const woody = profileFor('Woody');
  const wme = { ...me, id: 10, name: 'Woody', frame: 253 };
  const below = { ...arena(80).threats[0], z: 23, dz: 23, zGap: 23 };
  const flying = { ...arena(80), me: wme, threats: [below] };
  const knee = planAction('special_tiger_dash', { arena: { ...flying, me: { ...wme, frame: 0 } }, profile: woody, keys });
  assert.deepEqual(knee.step(flying, { down: [] }).hold, [keys.down], "Woody's fly crash steers down onto the enemy's line");
  const onLine = { ...flying, threats: [{ ...below, z: 0, dz: 0, zGap: 0 }] };
  assert.deepEqual(knee.step(onLine, { down: [] }).hold, [], 'no steer once on his line');

  const davis = profileFor('Davis');
  const dme = { ...me, id: 11, name: 'Davis', frame: 9 };
  const runOff = { ...arena(300), me: dme, threats: [{ ...arena(300).threats[0], z: 40, dz: 40, zGap: 40 }] };
  const charge = planAction('run_attack', { arena: runOff, profile: davis, keys });
  const running = { ...runOff, me: { ...dme, frame: 9 } };
  charge.step(running, { down: [] });
  const steer = charge.step(running, { down: [] });
  assert.ok(steer.hold.includes(keys.down) && !steer.tap?.includes(keys.attack), `run attack steers before swinging: ${JSON.stringify(steer)}`);
  const level = { ...running, threats: [{ ...running.threats[0], z: 5, dz: 5, zGap: 5 }] };
  assert.ok(charge.step(level, { down: [] }).tap?.includes(keys.attack), 'run attack swings once on his line');
  const stuck = planAction('run_attack', { arena: runOff, profile: davis, keys });
  let swung = false;
  for (let i = 0; i < 20 && !swung; i++) swung = !!stuck.step(running, { down: [] }).tap?.includes(keys.attack);
  assert.ok(swung, 'run attack still swings after 16 ticks off the line');
  console.log('12-13 steering onto the line: ok');
}

{
  // Neon's review of 6d8da63 (12-13): steering reaches every lane special, and the air dash does not overshoot.
  const steerOf = (name, char, id, frame, dz) => {
    const mine = { ...me, id, name: char, frame };
    const foe = { ...arena(80).threats[0], z: dz, dz, zGap: Math.abs(dz) };
    const a = { ...arena(80), me: mine, threats: [foe] };
    const plan = planAction(name, { arena: { ...a, me: { ...mine, frame: 0 } }, profile: profileFor(char), keys });
    return plan.steerKeys?.(a);
  };
  assert.deepEqual(steerOf('special_whirlwind_kick', 'Dennis', 9, 285, 30), [keys.down], "Dennis's whirlwind kick steers in its MP loop");
  assert.deepEqual(steerOf('special_fire_run', 'Firen', 7, 258, -30), [keys.up], "Firen's fire run steers in its MP loop");
  assert.deepEqual(steerOf('special_dash_sword', 'Deep', 1, 300, 30), [keys.down], "Deep's dash sword steers late in the move");
  assert.deepEqual(steerOf('special_tiger_dash', 'Woody', 10, 253, 10), [], 'a 10 px gap is not steered in the air (dvz 4 drifts ~36)');
  assert.deepEqual(steerOf('special_tiger_dash', 'Woody', 10, 253, 30), [keys.down], 'a 30 px gap is');
  assert.equal(steerOf('special_tiger_dash', 'Woody', 10, 0, 30), null, 'no steering before the move starts');

  // A dash already on his line (3 < dz < 16) does not hold Up/Down at the jump.
  const davis = profileFor('Davis');
  const dme = { ...me, id: 11, name: 'Davis', frame: 9 };
  const close = { ...arena(120), me: dme, threats: [{ ...arena(120).threats[0], z: 8, dz: 8, zGap: 8 }] };
  const dash = planAction('dash_attack', { arena: close, profile: davis, keys });
  const jump = dash.step(close, { down: [] });
  assert.deepEqual(jump, { hold: [keys.right], tap: [keys.jump] }, `an on-line dash goes straight: ${JSON.stringify(jump)}`);
  // Run past him while off his line: go now instead of running on.
  const past = { ...close, threats: [{ ...close.threats[0], x: -40, dx: -40, z: 60, dz: 60, zGap: 60, infront: false }] };
  const offLine = { ...close, threats: [{ ...close.threats[0], z: 60, dz: 60, zGap: 60 }] };
  const run = planAction('run_attack', { arena: offLine, profile: davis, keys });
  assert.ok(!run.step(offLine, { down: [] }).tap?.includes(keys.attack), 'off his line the run steers first');
  assert.ok(run.step(past, { down: [] }).tap?.includes(keys.attack), 'a run that passed him swings instead of running on');
  console.log('12-13 steering review fixes: ok');
}

{
  // 12-14 accidental rolls. (1) A block picked mid-run brakes first, then blocks; it rolls (Defend while running) only
  // when a hit is due within 12 ticks, as on 12-05 (d163912; 7dd30eb had made every running block a roll).
  const henry = profileFor('Henry');
  const runner = { ...me, id: 4, name: 'Henry', frame: 9 };
  const calm = { me: runner, threats: [{ slot: 11, id: 11, name: 'Davis', frame: 0, waiting: 0, x: 300, z: 0, y: 0, dx: 300,
    dz: 0, gap: 300, zGap: 0, yGap: 0, facing: 'left', infront: true }], items: [], energy: [], walls: [], flying: [] };
  const braking = planAction('defend', { arena: calm, profile: henry, keys }).step(calm, { down: [] });
  assert.ok(!braking.hold.includes(keys.defend), `a calm running block brakes first: ${JSON.stringify(braking)}`);
  const hot = { ...calm, threats: [{ ...calm.threats[0], frame: 70, x: 30, dx: 30, gap: 30 }] };
  assert.deepEqual(planAction('defend', { arena: hot, profile: henry, keys }).step(hot, { down: [] }).hold, [keys.defend],
    'a running block with a hit due inside the roll rolls');
  // 12-16: the roll covers 12 ticks for most fighters (Henry 21); a shot due after it, or a second one right behind
  // the first, brakes and blocks instead.
  assert.equal(rollCover(idFor('Davis')), 12, 'Davis rolls 12 ticks with no body');
  const star = (range) => ({ slot: 60 + range, id: 209, name: 'star', hostile: true, speed: 10, range, dz: 0, vz: 0, frame: 0 });
  const shot = (ranges) => ({ ...calm, energy: [], items: ranges.map(star) });
  const davis2 = profileFor('Davis');
  const runD = { ...runner, id: idFor('Davis'), name: 'Davis' };
  const at = (ranges) => planAction('defend', { arena: { ...shot(ranges), me: runD }, profile: davis2, keys })
    .step({ ...shot(ranges), me: runD }, { down: [] }).hold;
  assert.deepEqual(at([80]), [keys.defend], 'one star landing inside the roll: roll');
  assert.ok(!at([300]).includes(keys.defend), 'a star landing after the roll ends: brake first');
  assert.ok(!at([80, 200]).includes(keys.defend), 'a second star right behind the first: brake first');
  // 12-19 logging: each tick says what the running block did and why it braked.
  const step = (ranges) => planAction('defend', { arena: { ...shot(ranges), me: runD }, profile: davis2, keys })
    .step({ ...shot(ranges), me: runD }, { down: [] });
  assert.equal(step([80]).roll, true, 'the roll is tagged');
  assert.equal(braking.brake, true, 'the brake is tagged');
  assert.equal(braking.why, 'nothing_due', 'a calm brake says nothing was due');
  assert.equal(step([300]).why, 'lands_after_roll', 'a brake for a star after the roll says so');
  assert.equal(step([80, 200]).why, 'follow_up', 'a brake for a second star says so');

  // (2) 12-15 (the owner, on typing a Defend+forward special in the usual two beats toward the enemy: "agreed"). With
  // the enemy behind there is no separate turn tap: Defend+Left, then the key; the game's left combo reader turns the
  // fighter (px.js `this.As=1`). The old turn tap and Defend+that same direction was a double tap that ran and rolled
  // (2026-12-13T19-13-39 t16-22).
  const stand = { ...me, id: 4, name: 'Henry', frame: 0, mp: 500 };
  const behind = { me: stand, threats: [{ ...calm.threats[0], x: -300, dx: -300, infront: false }],
    items: [], energy: [], walls: [], flying: [] };
  const arrow = planAction('special_super_arrow', { arena: behind, profile: henry, keys });
  const taps = [];
  for (let i = 0; i < 8; i++) { const s = arrow.step(behind, { down: [] }); if (s.tap?.length) taps.push(s.tap); }
  assert.deepEqual(taps, [[keys.defend, keys.left], [keys.jump]], `behind: Defend+Left, then the key, no turn tap: ${JSON.stringify(taps)}`);
  // Behind and off our line: the line hold steps onto his line with no turn tap, then the same two beats.
  const offBehind = { ...behind, threats: [{ ...behind.threats[0], z: 20, dz: 20, zGap: 20 }] };
  const arrow2 = planAction('special_super_arrow', { arena: offBehind, profile: henry, keys });
  const holdStep = arrow2.step(offBehind, { down: [] });
  assert.ok(!holdStep.tap?.length && holdStep.hold?.includes(keys.down), `off the line: steps down, taps nothing: ${JSON.stringify(holdStep)}`);
  const offTaps = [];
  for (let i = 0; i < 8; i++) { const s = arrow2.step(behind, { down: [] }); if (s.tap?.length) offTaps.push(s.tap); }
  assert.deepEqual(offTaps, [[keys.defend, keys.left], [keys.jump]], `off the line and behind: ${JSON.stringify(offTaps)}`);
  // The enemy crosses behind after Defend+Right went in: only the new direction is tapped, never a fresh Defend.
  const ahead0 = { ...behind, threats: [{ ...behind.threats[0], x: 300, dx: 300, infront: true }] };
  const arrow3 = planAction('special_super_arrow', { arena: ahead0, profile: henry, keys });
  assert.deepEqual(arrow3.step(ahead0, { down: [] }).tap, [keys.defend, keys.right], 'in front: Defend+Right');
  assert.deepEqual(arrow3.step(behind, { down: [] }).tap, [keys.left], 'he crossed: tap Left only');
  // In front: the two-beat typing is unchanged.
  const ahead = { ...behind, threats: [{ ...behind.threats[0], x: 300, dx: 300, infront: true }] };
  const plain = planAction('special_super_arrow', { arena: ahead, profile: henry, keys });
  assert.deepEqual(plain.step(ahead, { down: [] }).tap, [keys.defend, keys.right], 'an enemy in front: Defend+direction together');
  console.log('12-14 no accidental rolls (running block, turn before a Defend combo): ok');
}
