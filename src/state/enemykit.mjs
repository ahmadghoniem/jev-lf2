/**
 * The enemy's special moves as Drex reads them: what each looks like when it
 * comes, what it costs and does, and how its ball fares against ours. Drex
 * was told only "attacking" and could not tell Dennis's whirlwind kick, which
 * sends a ball back, from his energy ball (the user: "describe the enemies
 * movement… he can't map it to what the enemy move does", 2026-10-20). Built
 * from the move and frame data, in the same words for every fighter, never as
 * keys. The ball classes are the game's own states (LF-Empire "States"; how
 * px.js settles them is in scratch/enemy-kit/ball-rules.md): 3000 a normal
 * ball, 3006 a piercing ball, 3005 the ball-breaker.
 */

import { profileFor, framesFor, index, weapons } from '../lf2data/tables.mjs';
import { steers } from '../lf2data/profile.mjs';
import { plainName } from './options.mjs';
import { holdTransform } from '../lf2data/frames.mjs';

/** The frames a fighter's move plays, from its entry frame along `next`. */
function chainOf(frames, entry) {
  const out = [];
  for (let id = entry, n = 0; n < 40 && frames?.[id] && !out.some((c) => c.id === id); n++) {
    out.push({ id, frame: frames[id] });
    const next = frames[id].next;
    if (typeof next !== 'number' || next <= 0 || next >= 999) break;
    id = next;
  }
  return out;
}

/** The frames a spawned object plays from the action it is spawned at, through the copies it makes of itself. */
function playedFrom(frames, id, action) {
  const seen = new Set();
  const todo = [action ?? 0];
  while (todo.length && seen.size < 80) {
    for (let f = todo.pop(), n = 0; n < 40 && frames[f] && !seen.has(f); n++) {
      seen.add(f);
      for (const o of frames[f].opoint ?? []) if (o.oid === id) todo.push(o.action);
      const next = frames[f].next;
      if (typeof next !== 'number' || next <= 0 || next >= 999) break;
      f = next;
    }
  }
  return [...seen].map((f) => frames[f]);
}

/** Freeze's ice ball, which turns the base balls it hits to ice (px.js 907809). */
const ICE_BALL = 209;
/**
 * The balls Freeze, his ice ball and his ice sword rewrite into an ice ball (px.js 907809): John 200, Deep 203,
 * Dennis 205, Woody 206, Davis 207, Dennis's chase 215, Jack 216. Firen's ball (210) is not among them, and neither
 * are Henry's arrows or Rudolf's stars.
 */
const ICE_TURNS = [200, 203, 205, 206, 207, 215, 216];
/** Whose balls those are, once each, in the sentence Freeze's ice ball gets. */
function iceTurnWhose() {
  const names = [];
  for (const id of ICE_TURNS) {
    const who = (index.find((r) => r.id === id)?.file ?? '').split('_')[0];
    const name = who ? `${who[0].toUpperCase()}${who.slice(1)}'s` : '';
    if (name && !names.includes(name)) names.push(name);
  }
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names.at(-1)}` : (names[0] ?? '');
}

/**
 * Why a plain punch does not send this ball back, or null when it does.
 *
 * px.js sends a state-3000 ball to frame 30 when a fighter's attack box touches it, unless the hitter's box carries
 * effect 2 or 20 (scratch/enemy-kit/ball-rules.md; checked at 907809: `2!=d.effect&&20!=d.effect` on the attacker's
 * itr). Frame 31 of most balls then spawns a copy facing back (`returns` below). A piercing ball (3006) and a
 * ball-breaker (3005) are not state 3000. One that steers is left out. Deep's ball has no copy on frame 31, so a
 * punch makes it vanish. Firen's ball (210) is state 3000, does not steer, and its frame 31 spawns a copy facing back,
 * so a plain punch (effect 0) sends it back; its own effect 2 only applies when it hits another ball.
 */
export function punchReturnReason(id, frame) {
  const frames = framesFor(id);
  const f = frames?.[frame];
  if (f?.state !== 3000) return 'not_normal';
  if (steers(id, frames, frame)) return 'homing';
  if (!frames[30] || !(frames[31]?.opoint ?? []).some((o) => o.oid === id)) return 'no_return';
  return null;
}

/**
 * How a spawned object fares against balls, blocks and hits, from the frames
 * it plays: one object can be several things, as Freeze's column object (212)
 * is a whirlwind from action 150 and a row of ice columns from action 100.
 * Null for an object that touches nothing (Henry's puff behind his blastpush)
 * or only fighters (Firen's trail on the burn run, effect 20).
 */
function ballOf(id, action) {
  const row = index.find((r) => r.id === id);
  const frames = framesFor(id);
  if (!row || !frames) return null;
  if (row.type !== 3) return { cls: 'thrown', name: plainName(row.file) };
  const live = playedFrom(frames, id, action).filter((f) => (f.itr ?? []).length || (f.bdy ?? []).length);
  if (!live.length) return null;
  if (live.every((f) => (f.itr ?? []).every((it) => it.effect === 20))) return null;
  const states = new Set(live.map((f) => f.state));
  const cls = live.some((f) => (f.itr ?? []).some((it) => it.kind === 15 || it.kind === 16)) ? 'whirl'
    : states.has(3005) ? 'strongest' : states.has(3006) ? 'piercing' : states.has(18) ? 'flame'
    : states.has(15) ? 'column' : 'normal';
  // How long it lives, along `next` from its first frame till it ends (#16: Henry's and Louis's wind is a 15-tick gust).
  let life = 0;
  for (let f = action ?? 0, n = 0; frames[f] && n < 60; n++) {
    life += (frames[f].wait ?? 0) + 1;
    const next = frames[f].next;
    if (typeof next !== 'number' || next <= 0 || next >= 999 || next === f) break;
    f = next;
  }
  // Frame 31 is the rebound: most balls spawn a copy of themselves facing back.
  return { cls, returns: (frames[31]?.opoint ?? []).some((o) => o.oid === id), ice: id === ICE_BALL, life };
}

/** Whether an object's own frames from `action`, along `next`, carry any hit or body box. */
function ownBoxes(id, action) {
  const f = framesFor(id);
  for (let a = action ?? 0, n = 0; f?.[a] && n < 40; n++) {
    if ((f[a].itr ?? []).length || (f[a].bdy ?? []).length) return true;
    const next = f[a].next;
    if (typeof next !== 'number' || next <= 0 || next >= 999 || next === a) break;
    a = next;
  }
  return false;
}

function moveBall(frames, m) {
  let found = null, behind = false;
  for (const { frame } of chainOf(frames, m.entry)) {
    for (const o of frame.opoint ?? []) {
      const b = ballOf(o.oid, o.action);
      if (!b) continue;
      // One sent the other way as well (Louis's blastpush: one forward, one behind; #16). Only one with boxes of its
      // own along its frames: Henry's backward spawn is smoke (action 20, no box; lf2-s10 round 2, Seat B).
      if (o.facing === 1) { if (ownBoxes(o.oid, o.action)) behind = true; }
      else if (!found) found = b;
    }
  }
  return found ? { ...found, behind } : null;
}

/** What a ball is called, the class word first. */
const BALL_WORD = {
  normal: 'a normal ball', piercing: 'a piercing ball', strongest: 'a ball-breaker',
  flame: 'a flame', column: 'an ice column', whirl: 'a whirlwind',
};

/** What each class does when it meets a ball of ours, a block and a hit. */
function ballText(b) {
  if (!b) return '';
  // Same-class meetings (#14, engine-proofs B4): two ball-breakers, or two piercing balls, vanish together.
  if (b.cls === 'strongest') return 'It wipes out any ball it meets and carries on, except another ball-breaker: the two vanish together; a block takes its hit without stopping it, and no punch or kick sends it back.';
  if (b.cls === 'piercing') return 'It goes through normal balls, wiping them out; a ball-breaker stops it, and against another piercing ball both vanish; a block takes its hit without stopping it, and no punch or kick sends it back.';
  if (b.cls === 'whirl') return 'A block does not stop it, and balls pass through it.';
  if (b.cls === 'flame') return 'Its fire burns away a normal ball that flies into it, and nothing can hit the fire.';
  // A8: a piercing ball or a ball-breaker breaks the column and flies on (interaction table).
  if (b.cls === 'column') return 'A ball or thrown weapon that meets the ice breaks it: a normal ball or a weapon is wiped out with it, a piercing ball or a ball-breaker flies on.';
  if (b.cls === 'normal') {
    const whose = iceTurnWhose();
    // The ice ball is not stopped by turning one (#13, engine-proofs B6): it flies on.
    const ice = b.ice && whose ? `, or, if yours is ${whose}, yours turns to ice and flies back at you while this one flies on` : '';
    return `A normal ball of yours and it wipe each other out${ice}; a punch or kick of yours ${b.returns ? 'sends it back' : 'makes it vanish'}.`;
  }
  return '';
}

/** Kicks, a sword or punches, from the frame names the data gives the move: [on the move, in place]. */
function limbOf(chain) {
  const names = chain.map(({ frame }) => frame.name ?? '').join(' ').toLowerCase();
  return /foot|leg|kick/.test(names) ? ['kicking', 'kicks'] : /sword/.test(names) ? ['swinging a sword', 'swings a sword']
    : /punch/.test(names) ? ['punching', 'punches'] : ['striking', 'strikes'];
}

const UTILITY = {
  heal_self: 'heals itself', heal_ally: 'heals an ally', weapon: 'makes a weapon and holds it',
  lift: 'lifts everyone around it', teleport_to_enemy: 'teleports next to you', teleport_to_ally: 'teleports to an ally',
  invisible: 'turns invisible', clone: 'makes copies of itself', transform: 'turns into another fighter',
  grab: 'grabs you from a distance',
};

/** The fire a move leaves on the ground (Firen's run: firen_flame frames named ground_fire), read from its hit: what
 *  standing in it does. The owner, 2026-11-22: say that standing in it gets you hurt, not only that a block does not stop it. */
function groundFireText(chain) {
  for (const { frame } of chain) {
    for (const o of frame.opoint ?? []) {
      const of = framesFor(o.oid);
      if (of?.[o.action]?.name !== 'ground_fire') continue;
      for (let id = o.action, n = 0; of[id] && n < 12; id = of[id].next, n++) {
        const hit = (of[id].itr ?? []).find((i) => i.kind === 0 && i.injury);
        if (!hit) continue;
        // A block takes the ground fire (#18, engine-proofs G1/G5: bdefend 3, never from behind); the burn comes once
        // the guard breaks under its touches and the run's hits.
        return ` The fire it leaves on the ground hurts whoever stands in it, ${hit.injury}${hit.vrest ? ` every ${hit.vrest} ticks` : ''}`
          + `${(hit.fall ?? 0) > 60 ? ', knocking you down' : ''}${hit.effect === 20 ? ' and setting you on fire' : ''}`
          + `; a block takes it, ${hit.bdefend ?? 0} guard a touch, but held in it while the run hits you the guard breaks and the fire burns you.`;
      }
    }
  }
  return '';
}

/** What the move looks like as it comes: the words both the list and "doing" use. */
function lookOf(m, chain, b) {
  if (m.becomes === 'armour_off') return 'throws off its armour';
  if (m.becomes === 'last_caught') return 'turns into the last fighter it turned into';
  if (m.kind === 'utility') return UTILITY[m.effect] ?? 'uses a move of its own';
  if (m.shield) return 'casts a force field';
  if (m.form === 'whirlwind') return 'raises a whirlwind that drifts forward';
  if (m.form === 'stream') return 'pours fire out in front of it';
  if (m.form === 'burst') return 'sets off a blast around it';
  if (m.form === 'charge') {
    const speed = Math.max(0, ...chain.map(({ frame }) => frame.dvx ?? 0).filter((v) => v < 500));
    return `charges forward on fire${speed ? ` at ${speed} a tick` : ''}, leaving fire behind${m.held ? ', running on until its MP runs out or it stops' : ''}`;
  }
  if (b?.cls === 'column') return 'sends a row of ice columns up out of the ground toward you';
  if (b?.cls === 'thrown' && m.volley) {
    const n = m.volley.shots.filter((s) => s.tick === m.volley.shots[0].tick).length;
    return `fires ${n} ${b.name.replace(/^\w+'s /, '')}s at once${n > 1 ? ', spreading out' : ''}`;
  }
  if (b?.cls === 'thrown') return `throws ${b.name}`;
  // A short-lived ball-breaker is a gust of wind, not a ball thrown (#16; the owner, 11-25: "a unique action of it's own").
  if (b?.cls === 'strongest' && b.life && b.life <= 25) return `blows a gust of wind forward${b.behind ? ' and one behind it' : ''} that lasts about ${b.life} ticks (it counts as a ball-breaker)`;
  if (b && BALL_WORD[b.cls]) return `throws ${b.ice ? 'an ice ball (a normal ball that freezes)' : BALL_WORD[b.cls]}${m.homes ? ' that steers itself to you' : ''}`;
  const [moving, still] = limbOf(chain);
  if (m.leaps) return `leaps forward about ${Math.round((m.travel ?? 0) / 10) * 10}, ${moving}`;
  if ((m.travel ?? 0) > 60) return `rushes forward about ${Math.round(m.travel / 10) * 10}, ${moving}`;
  return `${still} where it stands`;
}

function damageText(m, b = null) {
  if (m.shield) return `${m.hits} hits for ${m.totalDamage}, then ${m.shield.damage}${m.shield.knocksDown ? ' and a knock-down' : ''} to whoever walks into the field in the next ${m.shield.ticks} ticks`;
  // A volley: each shot's damage, then what lands at each distance (Henry's
  // 5 arrows, 25 each; how many land is left to the reader).
  if (b?.cls === 'thrown' && m.volley?.shots?.length) {
    const f = m.falloff ?? [];
    const to = (x) => Math.round(x.to / 5) * 5;
    const bands = f.length > 1 ? `: ${f.map((x, i) => `${x.injury} ${i ? 'to' : 'within'} about ${to(x)}`).join(', ')}` : '';
    const more = m.volley.loopShots && m.volley.loopMp ? `; it can fire ${m.volley.loopShots} more for every further ${m.volley.loopMp} MP` : '';
    return `${m.volley.shots[0].damage} each${bands}${more}`;
  }
  const near = m.falloff?.[0]?.injury;
  const far = m.falloff?.at(-1)?.injury;
  // Every band (the user, 2026-11-05): Henry's blastpush read "80 up close, 5
  // farther off" with its 55 to about 385 and 20 to about 495 left out.
  if (near != null && near !== far) return m.falloff.map((x, i) => `${x.injury} ${i ? 'to' : 'within'} about ${Math.round(x.to / 5) * 5}`).join(', ');
  if (near != null) return `${near}`;
  const total = m.totalDamage ?? m.damage;
  // Each hit's damage (agy's review, 2026-11-05): "3 hits for 75" hid the 25 a hit.
  const each = m.hitDamages ?? [];
  if (m.hits > 1 && each.length === m.hits) {
    return each.every((d) => d === each[0]) ? `${m.hits} hits of ${each[0]} (${total} in all)` : `${m.hits} hits for ${total} (${each.join(', ')})`;
  }
  return `${m.hits > 1 ? `${m.hits} hits for ` : ''}${total}`;
}

/** A ball thrown again on Attack: Firen's 3 fireballs, Davis's balls that go on for as long as MP lasts. */
function ballVolley(m, b) {
  const v = m.volley;
  if (!v?.shots?.length || v.shots.length < 2 || b?.cls === 'thrown') return '';
  const last = v.shots.at(-1);
  return v.loopShots && v.loopMp
    ? `; pressing on, it throws more, ${v.loopShots} for every further ${v.loopMp} MP`
    : `; pressing on, it throws up to ${v.shots.length} in a row, ${last.mp} MP in all`;
}

/** The ground a fire stream, a blast or a row of columns covers. */
function areaText(m, b) {
  if (!m.range) return '';
  if (m.form === 'burst') return `, reaching about ${m.range} around it`;
  if (m.form === 'stream' || b?.cls === 'column') return `, reaching about ${m.range}`;
  return '';
}

/** Ordinal for the hit that breaks a block. */
const nth = (k) => ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'][k - 1] ?? `${k}th`;

/** A utility move whose look leaves out what decides a fight: when it works, how far, what it costs the one hit. */
function utilityText(m, look, frames) {
  if (m.becomes === 'last_caught') {
    const into = holdTransform(frames);
    return `${into?.mp ?? m.mp} MP: throws a fighter it holds by the neck and turns into it at once, fighting with that fighter's moves until it turns back at no MP; after that it can turn into the same fighter again at no MP. Before such a catch it cannot.`;
  }
  if (m.becomes === 'armour_off') return `${m.mp} MP: throws off its armour for the rest of the fight${m.hpBelow ? `, only below ${m.hpBelow} HP` : ''}.`;
  // px.js: each one the flute lifts loses 20 HP when it lands (options.mjs `lift`).
  if (m.effect === 'lift' && m.lift?.boxes?.length) {
    const front = Math.max(...m.lift.boxes.map((x) => x.front));
    return `${m.mp} MP: lifts into the air everyone within about ${front} in front of it and ${m.lift.behind} behind; each one lifted loses 20 HP when it lands and cannot flip upright before landing.`;
  }
  if (m.effect === 'invisible' && m.hiddenTicks) return `${m.mp} MP: turns invisible for about ${m.hiddenTicks} ticks, and its MP does not refill meanwhile.`;
  // px.js puts the teleporter 120 from its target on the target's line; Woody
  // landed 120 in front of Davis, 1 off his line, from 150, 300 and 500 away
  // (scratch/kit-verify-live.mjs, 2026-11-05).
  if (m.effect === 'teleport_to_enemy') return `${m.mp} MP: teleports to about 120 in front of you, on your line.`;
  // px.js: a frame of state 1700 (John's heal) starts a counter of 100 ticks
  // that adds 8 HP every 8 ticks, 104 at most, never past the HP that can grow
  // back (the dark part of the bar); a hit does not stop it once started.
  // Measured: 124 HP back in 8 s against 20 without it (kit-verify-live.mjs).
  if (m.effect === 'heal_self') return `${m.mp} MP: heals itself up to about 100 HP over about 100 ticks, but never past the HP that can still grow back; once started, a hit does not stop it.`;
  // Louis's catch (the only grab of the ten), from 40-130 away in the same
  // test: 65 within 70, 47-50 at 100 (caught, spun and thrown), missed at 130.
  if (m.effect === 'grab') return `${m.mp} MP: lunges and grabs you from up to about 100 away: 65 if you are close, about 50 from a spin and throw if farther.`;
  // A weapon it makes: its swings from the weapon's data (Freeze's ice sword hit 30 a swing and froze, 4 of 4).
  const w = m.effect === 'weapon' && m.weaponId != null ? Object.values(weapons ?? {}).find((x) => x.id === m.weaponId) : null;
  if (w?.attacks?.normal) {
    const a = w.attacks;
    const ice = Object.values(a).some((x) => x.effect === 3);
    return `${m.mp} MP: makes ${ice ? 'an ice weapon' : 'a weapon'} and holds it: ${a.normal.injury} a swing${a.run ? `, ${a.run.injury} running` : ''}${ice ? ', freezing you' : ''}.`;
  }
  if (m.effect === 'clone' && m.clones) return `${m.mp} MP: makes ${m.clones.count} copies of itself, ${m.clones.hp} HP each.`;
  return `${m.mp} MP: ${look}.`;
}

function describe(m, chain, b, frames = null) {
  const look = lookOf(m, chain, b);
  if (m.kind === 'utility') return utilityText(m, look, frames);
  // A ball-breaker's or piercing ball's class line already says a block takes its hit without stopping it; a guard
  // cost over 30 (Henry's blastpush and super arrow, Louis's blastpush: 60) still breaks the block, so it is said too.
  const guard = b?.cls === 'whirl' ? ''
    : ['strongest', 'piercing'].includes(b?.cls) ? ((m.bdefend ?? 0) > 30 ? ' Blocking it breaks your block.' : '')
    : m.breaksGuard ? ' A block does not stop it.'
    : (m.bdefend ?? 0) > 30 ? ' Blocking it breaks your block.'
    : m.breaksBlockAt ? ` A block holds against the hit${m.breaksBlockAt > 2 ? 's' : ''} before its ${m.breaksBlockAt === m.hits ? 'last' : nth(m.breaksBlockAt)}, which breaks it.`
    : ' A block stops it.';
  // Davis's jump hit and Deep's leaping sword strike only on Attack in the air (`followUp`).
  const inAir = m.leaps && m.followUp?.includes('attack') ? ', but only if it presses Attack in the air' : '';
  // #12 (engine-proofs F1, B5): Deep's ball and Henry's super arrow have no copy on frame 31, so they vanish in it.
  const fieldText = m.shield ? " A ball that flies into it is sent back at you, except Deep's ball and Henry's super arrow, which vanish in it; a ball-breaker vanishes; a thrown weapon is knocked out of the air and falls harmless."
    : m.form === 'charge' ? groundFireText(chain) : '';
  // A hit's reach and how soon it lands after it starts: Woody's free up-kick
  // (reach 67, 4 ticks) did 2,027 of 4,507 HP in 9 games of 2026-10-20 while
  // its line said only "punches where it stands, 70".
  const reach = m.kind === 'melee' && m.reach ? `, reaching about ${Math.round(m.reach / 5) * 5}` : '';
  const lands = m.kind === 'melee' && m.hitTicks ? `, landing ${m.hitTicks} ticks after it starts` : '';
  return `${m.mp} MP: ${look}, ${damageText(m, b)}${inAir}${m.knocksDown ? ', knocking you down' : ''}${reach}${areaText(m, b)}${lands}`
    + `${m.element === 'ice' ? ', freezing you' : m.element === 'fire' ? ', setting you on fire' : ''}${ballVolley(m, b)}.`
    + `${b && b.cls !== 'thrown' ? ` ${ballText(b)}` : ''}${guard}${fieldText}`;
}

const kits = new Map();

/** A fighter's specials as told, and which frames belong to which, by data id; null for one with none. */
function kitOf(id, name) {
  if (kits.has(id)) return kits.get(id);
  const profile = profileFor(name);
  const frames = framesFor(id);
  let kit = null;
  if (profile && frames) {
    const lines = [];
    const byFrame = new Map();
    // Moves that act only on the enemy's own ally (John's heal, Woody's
    // teleport to a teammate) are left out while games are 1 v 1 (the user,
    // 2026-11-04: "we can remove for now").
    const allyOnly = (x) => x.effect === 'heal_ally' || x.effect === 'teleport_to_ally';
    const followKey = { attack: 'a', jump: 'j', defend: 'd' };
    for (const m of profile.moves.filter((x) => x.category === 'special' && !x.needsWeapon && !allyOnly(x))) {
      const chain = chainOf(frames, m.entry);
      // A move with a form of its own is told by the form, keeping only its
      // fire or whirlwind: Julian's blast object also plays piercing frames.
      const spawned = m.kind === 'ranged' ? moveBall(frames, m) : null;
      const b = !m.form || ['flame', 'whirl'].includes(spawned?.cls) ? spawned : null;
      lines.push(describe(m, chain, b, frames));
      const look = lookOf(m, chain, b);
      for (const { id: f } of chain) if (!byFrame.has(f)) byFrame.set(f, look);
      for (const k of (m.followUp ?? []).map((x) => followKey[x]).filter(Boolean)) {
        for (const { frame } of chain) {
          const target = frame.transitions?.[k];
          if (target) for (const { id: f } of chainOf(frames, target)) if (!byFrame.has(f)) byFrame.set(f, look);
        }
      }
    }
    // Map basic attacks too so `move` is neutral and universal across all enemy attacks,
    // and list basic attacks whose bdefend breaks or goes through a block (read from frame data).
    const SHARED_NON_ATTACK = new Set(['standing', 'walking', 'running', 'jumping', 'crouch', 'dash', 'dash_defend']);
    const breaks = new Set(), through = new Set();
    for (const m of profile.moves.filter((x) => x.category !== 'special' && !x.needsWeapon)) {
      const chain = chainOf(frames, m.entry);
      const plain = m.kind === 'ranged' ? 'plain shot' : m.name.replace(/_/g, ' ');
      let maxBd = 0;
      for (const { id: f, frame } of chain) {
        if (!SHARED_NON_ATTACK.has(frame.name) && !byFrame.has(f)) byFrame.set(f, plain);
        for (const it of frame.itr ?? []) if (it.kind === 0) maxBd = Math.max(maxBd, it.bdefend ?? 0);
      }
      if (maxBd > 60) through.add(plain);
      else if (maxBd > 30) breaks.add(plain);
    }
    const basicGuard = [
      breaks.size ? `Its ${[...breaks].join(', ')} break${breaks.size === 1 ? 's' : ''} a block` : '',
      through.size ? `its ${[...through].join(', ')} go${through.size === 1 ? 'es' : ''} through a block` : '',
    ].filter(Boolean).join('; ');
    if (lines.length) {
      kit = {
        lines: [
          ...lines,
          ...(basicGuard ? [`${basicGuard[0].toUpperCase()}${basicGuard.slice(1)}.`] : []),
          // A10 (housekeeping-1202.md): "Any punch or kick of its sends a normal ball of yours back at you." is gone
          // (the owner, 12-02: "it should be removed"; our bot cannot act on it, and it was wrong for Henry and Rudolf,
          // incomplete for Freeze and Deep). Our own melee specials' line stays (options.mjs ballBackText).
        ],
        byFrame,
      };
    }
  }
  kits.set(id, kit);
  return kit;
}

/** The enemy's special moves for the state, or null when it has none. */
export const enemyMoves = (t) => (t ? kitOf(t.id, t.name)?.lines ?? null : null);

/** The special the enemy is in, in the list's own words ("rushes forward about 230, kicking"), or null. */
export const enemyMoveNow = (t) => (t ? kitOf(t.id, t.name)?.byFrame.get(t.frame) ?? null : null);

/**
 * The frames a thing in the air still plays that can hit, from the one it is
 * in along `next`: none for a ball bursting (px.js 3001, 3002) or bouncing off
 * (3003, whose copy facing back is a new object), and the flying frames for
 * one being born (John's biscuit, 40-43).
 */
function chainAhead(item) {
  const frames = framesFor(item?.id);
  const chain = [];
  for (let id = item?.frame, seen = new Set(); frames?.[id] && !seen.has(id) && seen.size < 40;) {
    seen.add(id);
    const f = frames[id];
    chain.push(f);
    if (typeof f.next !== 'number' || f.next === 0 || f.next >= 999) break;
    id = Math.abs(f.next);
  }
  return chain;
}
const liveAhead = (item) => chainAhead(item).filter((f) => (f.itr ?? []).length);

/**
 * A thing in the air in its class words, from the frames it still plays that
 * can hit (`ballOf`'s order): "a normal ball"; by its owner and frame name when
 * no class fits; null when none can. By the frame it was in alone, a ball bursting
 * was named by its file in the danger list, "dennis_ball" or "davis_ball",
 * about 150 times in the student's asks of 2026-11-07, a name that fits a
 * fighter's normal ball and his ball-breaker alike (the user: "make sure to
 * fix it").
 */
export function ballNow(item) {
  const chain = chainAhead(item);
  const live = chain.filter((f) => (f.itr ?? []).length);
  if (!live.length) return null;
  const states = new Set(live.map((f) => f.state));
  // An ice column's tip frames are normal-ball frames (Freeze's 212, frames
  // 4-5 and 54-55), so the column's own state anywhere ahead names it.
  const cls = live.some((f) => f.itr.some((it) => it.kind === 15 || it.kind === 16)) ? 'whirl'
    : states.has(3005) ? 'strongest' : states.has(3006) ? 'piercing' : states.has(18) ? 'flame'
    : chain.some((f) => f.state === 15) ? 'column' : states.has(3000) ? 'normal' : null;
  if (cls) return BALL_WORD[cls];
  // Anything else that can still hit fits no class and goes by its owner and
  // its frame's own name: Firen's ground fire (211, 50-59), John's heal ball
  // (200, 50-54). The user, 2026-11-07: "labeled with their names".
  const owner = /^([a-z]+)_/.exec(index.find((r) => r.id === item.id)?.file ?? '')?.[1];
  const what = (live[0].name ?? '').replace(/_/g, ' ').trim();
  return owner && what ? `${owner[0].toUpperCase()}${owner.slice(1)}'s ${what}` : null;
}

/** A thing in the air that can hit nothing more: a ball bursting, or the frames a ball hit back plays while its copy flies back (the copy is listed). Left out of the danger list. */
export const ballSpent = (item) => !!item?.energy && !liveAhead(item).length;

/**
 * Ticks until a flying shot's hit box meets a fighter's body (`t`: x, facing, id, frame), the shot flying `dir` (1 to
 * the right, -1 to the left): from the front of its hit box to the near side of the body. The shot's own frames give
 * its speed a tick; a homing shot's frames have none, so its measured speed stands. A shot still in its box-less spawn
 * frames (John's biscuit 40-43, Louis's wind 50-52) is followed to its first frame with a hit box, counting those
 * ticks and that travel (T1, lf2-s11 Seat C). Null if it never gets a hit box, or does not get there within `lookahead`.
 */
export function ticksToMeet(shot, t, dir, lookahead = 90) {
  const frames = framesFor(shot.id);
  let f = frames?.[shot.frame];
  let hit = f?.itr?.find((b) => b.kind === 0);
  let lead = 0, x = shot.x, at = shot.frame;
  for (let waited = 0; f && !hit && lead < lookahead;) {
    x += dir * Math.abs(f.dvx ?? 0); lead++;
    if (++waited > (f.wait ?? 0)) {
      waited = 0;
      if (!f.next || f.next === 1000 || !frames[f.next]) return null;
      at = f.next; f = frames[at]; hit = f?.itr?.find((b) => b.kind === 0);
    }
  }
  if (!hit) return null;
  shot = { ...shot, x, frame: at };
  const front = shot.x + dir * (hit.x + hit.w - (f.centerx ?? 0));
  const tf = framesFor(t.id)?.[t.frame];
  const bdy = tf?.bdy?.[0];
  const fe = t.facing === 'left' ? -1 : 1;
  const edges = bdy ? [t.x + fe * (bdy.x - (tf.centerx ?? 0)), t.x + fe * (bdy.x + bdy.w - (tf.centerx ?? 0))] : [t.x, t.x];
  const gap = dir * ((dir > 0 ? Math.min(...edges) : Math.max(...edges)) - front);
  let n = shot.frame, waited = 0, v = Math.abs(f.dvx ?? 0) || Math.abs(shot.speed ?? 0), went = 0, ticks = 0;
  if (!v && gap > 0) return null;
  ticks = lead;
  while (went < gap && ticks < lookahead) {
    const fr = frames?.[n];
    if (fr?.dvx) v = Math.abs(fr.dvx);
    went += v; ticks++;
    // A shot whose chain ends (next 1000) before it gets there never meets (sol's review, 12-02: Henry's wind read 18
    // ticks to a body 1,000 away; its frames remove it after about 15). A next of 999 or 0 loops it in place.
    if (fr && ++waited > (fr.wait ?? 0)) {
      waited = 0;
      if (fr.next === 1000 && went < gap) return null;
      n = fr.next && fr.next !== 1000 && frames[fr.next] ? fr.next : n;
    }
  }
  return went < gap ? null : ticks;
}
