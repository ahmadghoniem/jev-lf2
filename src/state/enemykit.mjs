
import { profileFor, profileById, framesFor, index, weapons } from '../lf2data/tables.mjs';
import { steers } from '../lf2data/profile.mjs';
import { plainName } from './options.mjs';
import { holdTransform, BODY_HALF } from '../lf2data/frames.mjs';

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

const ICE_BALL = 209;
const ICE_TURNS = [200, 203, 205, 206, 207, 215, 216];
function iceTurnWhose() {
  const names = [];
  for (const id of ICE_TURNS) {
    const who = (index.find((r) => r.id === id)?.file ?? '').split('_')[0];
    const name = who ? `${who[0].toUpperCase()}${who.slice(1)}'s` : '';
    if (name && !names.includes(name)) names.push(name);
  }
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names.at(-1)}` : (names[0] ?? '');
}

export function punchReturnReason(id, frame) {
  const frames = framesFor(id);
  const f = frames?.[frame];
  if (f?.state !== 3000) return 'not_normal';
  if (steers(id, frames, frame)) return 'homing';
  if (!frames[30] || !(frames[31]?.opoint ?? []).some((o) => o.oid === id)) return 'no_return';
  return null;
}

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
  let life = 0;
  for (let f = action ?? 0, n = 0; frames[f] && n < 60; n++) {
    life += (frames[f].wait ?? 0) + 1;
    const next = frames[f].next;
    if (typeof next !== 'number' || next <= 0 || next >= 999 || next === f) break;
    f = next;
  }
  return { cls, returns: (frames[31]?.opoint ?? []).some((o) => o.oid === id), ice: id === ICE_BALL, life };
}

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
      if (o.facing === 1) { if (ownBoxes(o.oid, o.action)) behind = true; }
      else if (!found) found = b;
    }
  }
  return found ? { ...found, behind } : null;
}

const BALL_WORD = {
  normal: 'a normal ball', piercing: 'a piercing ball', strongest: 'a ball-breaker',
  flame: 'a flame', column: 'an ice column', whirl: 'a whirlwind',
};

function ballText(b) {
  if (!b) return '';
  if (b.cls === 'strongest') return 'It wipes out any ball it meets and carries on, except another ball-breaker: the two vanish together; a block takes its hit without stopping it, and no punch or kick sends it back.';
  if (b.cls === 'piercing') return 'It goes through normal balls, wiping them out; a ball-breaker stops it, and against another piercing ball both vanish; a block takes its hit without stopping it, and no punch or kick sends it back.';
  if (b.cls === 'whirl') return 'A block does not stop it, and balls pass through it.';
  if (b.cls === 'flame') return 'Its fire burns away a normal ball that flies into it, and nothing can hit the fire.';
  if (b.cls === 'column') return 'A ball or thrown weapon that meets the ice breaks it: a normal ball or a weapon is wiped out with it, a piercing ball or a ball-breaker flies on.';
  if (b.cls === 'normal') {
    const whose = iceTurnWhose();
    const ice = b.ice && whose ? `, or, if yours is ${whose}, yours turns to ice and flies back at you while this one flies on` : '';
    return `A normal ball of yours and it wipe each other out${ice}; a punch or kick of yours ${b.returns ? 'sends it back' : 'makes it vanish'}.`;
  }
  return '';
}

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

function groundFireText(chain) {
  for (const { frame } of chain) {
    for (const o of frame.opoint ?? []) {
      const of = framesFor(o.oid);
      if (of?.[o.action]?.name !== 'ground_fire') continue;
      for (let id = o.action, n = 0; of[id] && n < 12; id = of[id].next, n++) {
        const hit = (of[id].itr ?? []).find((i) => i.kind === 0 && i.injury);
        if (!hit) continue;
        return ` The fire it leaves on the ground hurts whoever stands in it, ${hit.injury}${hit.vrest ? ` every ${hit.vrest} ticks` : ''}`
          + `${(hit.fall ?? 0) > 60 ? ', knocking you down' : ''}${hit.effect === 20 ? ' and setting you on fire' : ''}`
          + `; a block takes it, ${hit.bdefend ?? 0} guard a touch, but held in it while the run hits you the guard breaks and the fire burns you.`;
      }
    }
  }
  return '';
}

function lookOf(m, chain, b) {
  if (m.becomes === 'armour_off') return 'throws off its armour';
  if (m.becomes === 'last_caught') return 'turns into the last fighter it caught';
  if (m.kind === 'utility') return UTILITY[m.effect] ?? 'uses a move of its own';
  if (m.shield) return 'casts a force field';
  if (m.form === 'whirlwind') return 'raises a whirlwind';
  if (m.form === 'stream') return 'pours fire out in front';
  if (m.form === 'burst') return 'sets off a blast around it';
  if (m.form === 'charge') return 'charges forward on fire';
  // State texts per the owner's 12-17 note 5 (L4): "spawn ice columns"; keep the word "blows" ("Blows goes both ways").
  if (b?.cls === 'column') return 'spawns ice columns';
  if (b?.cls === 'thrown' && m.volley) {
    const n = m.volley.shots.filter((s) => s.tick === m.volley.shots[0].tick).length;
    return `fires ${n} ${b.name.replace(/^\w+'s /, '')}s`;
  }
  if (b?.cls === 'thrown') return `throws ${b.name}`;
  if (b?.cls === 'strongest' && b.life && b.life <= 25) return b.behind ? 'blows gust both ways' : 'blows gust forward';
  if (b && BALL_WORD[b.cls]) return `throws ${b.ice ? 'an ice ball' : BALL_WORD[b.cls]}${m.homes ? ' that chases you' : ''}`;
  const [moving, still] = limbOf(chain);
  if (m.leaps) return `leaps forward ${Math.round((m.travel ?? 0) / 10) * 10}, ${moving}`;
  if ((m.travel ?? 0) > 60) return `rushes forward ${Math.round(m.travel / 10) * 10}, ${moving}`;
  return `${still} where it stands`;
}

function damageText(m, b = null) {
  if (m.shield) return `${m.hits} hits for ${m.totalDamage}`;
  if (b?.cls === 'thrown' && m.volley?.shots?.length) {
    const f = m.falloff ?? [];
    const to = (x) => Math.round(x.to / 5) * 5;
    const bands = f.length > 1 ? `: ${f.map((x, i) => `${x.injury} ${i ? 'to' : 'within'} ${to(x)}`).join(', ')}` : '';
    const more = m.volley.loopShots && m.volley.loopMp ? `; it can fire ${m.volley.loopShots} more for every further ${m.volley.loopMp} MP` : '';
    return `${m.volley.shots[0].damage} each${bands}${more}`;
  }
  const near = m.falloff?.[0]?.injury;
  const far = m.falloff?.at(-1)?.injury;
  if (near != null && near !== far) return m.falloff.map((x, i) => `${x.injury} ${i ? 'to' : 'within'} ${Math.round(x.to / 5) * 5}`).join(', ');
  if (near != null) return `${near}`;
  const total = m.totalDamage ?? m.damage;
  const each = m.hitDamages ?? [];
  if (m.hits > 1 && each.length === m.hits) {
    return each.every((d) => d === each[0]) ? `${m.hits} hits of ${each[0]} (${total} in all)` : `${m.hits} hits for ${total} (${each.join(', ')})`;
  }
  return `${m.hits > 1 ? `${m.hits} hits for ` : ''}${total}`;
}

function ballVolley(m, b) {
  const v = m.volley;
  if (!v?.shots?.length || v.shots.length < 2 || b?.cls === 'thrown') return '';
  const last = v.shots.at(-1);
  return v.loopShots && v.loopMp
    ? `; pressing on, it throws more, ${v.loopShots} for every further ${v.loopMp} MP`
    : `; pressing on, it throws up to ${v.shots.length} in a row, ${last.mp} MP in all`;
}

function areaText(m, b) {
  if (!m.range) return '';
  if (m.form === 'burst') return `, reaching ${m.range} around it`;
  if (m.form === 'stream' || b?.cls === 'column') return `, reaching ${m.range}`;
  return '';
}

const nth = (k) => ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'][k - 1] ?? `${k}th`;

const FIELD_CLAUSE = 'casts a force field in front that reflects most balls back, stops the rest, and hurts anyone who walks into it (40, knocks down unblocked)';
const TELEPORT_GAP = 120;
const ARMOUR_OFF_INTO = 50;

export function specialDesc(m, { frames = null, look = null, sameFacing = null, lastForm = null, profile = null, formText = null, swing = null } = {}) {
  if (m.shield) {
    return {
      whatItDoes: FIELD_CLAUSE,
      enemy: FIELD_CLAUSE,
      menu: FIELD_CLAUSE.replace(/^casts /, 'Cast '),
    };
  }
  if (m.becomes === 'last_caught') {
    const enemy = "throws a fighter it holds by the neck and turns into it at once, fighting with that fighter's moves until it turns back at no MP; after that it can turn into the same fighter again at no MP. Before such a catch it cannot";
    const menu = lastForm
      ? `Into ${lastForm.name}.${formText ? formText(lastForm, profile, { lead: `As ${lastForm.name}`, turned: true }) : ''}`
      : 'Needs a prior catch.';
    return { whatItDoes: enemy, enemy, menu };
  }
  if (m.becomes === 'armour_off') {
    const whatItDoes = `throws off its armour for the rest of the fight${m.hpBelow ? `, only below ${m.hpBelow} HP` : ''}`;
    const enemy = `${whatItDoes}. Until then the armour makes a hit deal a tenth of its damage and not stagger it; fire, ice and piercing hits get through, and the armour is off while it attacks or while its guard meter is above 1. Its armour line each tick says which`;
    const menu = `${m.hpBelow ? `It only works below ${m.hpBelow} HP.` : ''}${formText ? formText(profileById(ARMOUR_OFF_INTO), profile) : ''}`.trim();
    return { whatItDoes, enemy, menu };
  }
  if (m.effect === 'lift' && m.lift?.boxes?.length) {
    // Centre-to-centre, as every other printed reach (12-08 "one reach number"): the lift box's edge plus the body it
    // has to touch (BODY_HALF). Henry's flute: box edge 156, so 176; a game saw Rudolf lifted the tick he came within
    // 173 (the body's front edge is 15-23 from its centre by pose and facing; the owner, 12-14: "figure out the exact
    // figures ... from the game codebase").
    const front = Math.max(...m.lift.boxes.map((x) => x.front)) + BODY_HALF;
    const enemy = `lifts into the air everyone within ${front} in front of it and ${m.lift.behind + BODY_HALF} behind; each one lifted loses 20 HP when it lands and cannot flip upright before landing`;
    const wide = m.lift.boxes.reduce((a, b) => (b.front > a.front ? b : a));
    const deep = m.lift.boxes.reduce((a, b) => (b.depth > a.depth ? b : a));
    const menu = `Lift everyone within ${wide.front + BODY_HALF} in front, ${m.lift.behind + BODY_HALF} behind, ${wide.depth} off line`
      + `${deep.depth > wide.depth ? ` (${deep.depth} within ${deep.front + BODY_HALF})` : ''}: each one lifted loses 20 HP when it lands; hits ${m.hitTicks} ticks after the keys, plays ${m.lift.busyTicks} ticks.`;
    return { whatItDoes: enemy, enemy, menu };
  }
  if (m.effect === 'invisible' && m.hiddenTicks) {
    const enemy = `turns invisible for ${m.hiddenTicks} ticks; nothing can hit it and its MP does not refill meanwhile`;
    const menu = `Turn invisible for ${m.hiddenTicks} ticks: nothing can hit you, and your MP does not refill meanwhile.`;
    return { whatItDoes: enemy, enemy, menu };
  }
  if (m.effect === 'teleport_to_enemy') {
    const gone = m.goneTicks ?? m.startupTicks;
    const side = sameFacing == null ? ''
      : sameFacing ? ' Lands behind the enemy.'
      : ' Lands in front of the enemy.';
    const enemy = `teleports to ${TELEPORT_GAP} in front of you, on your line`;
    return { whatItDoes: enemy, enemy, menu: `Gone ${gone} ticks; reappears ${TELEPORT_GAP} away.${side}` };
  }
  if (m.effect === 'teleport_to_ally') {
    const gone = m.goneTicks ?? m.startupTicks;
    const enemy = 'teleports to an ally';
    return { whatItDoes: enemy, enemy, menu: `Gone ${gone} ticks; reappears next to an ally.` };
  }
  if (m.effect === 'heal_self') {
    const enemy = 'heals itself up to 100 HP over 100 ticks; once started, a hit does not stop it';
    const menu = 'Heals up to 100 HP over 100 ticks; once started, a hit does not stop it.';
    return { whatItDoes: enemy, enemy, menu };
  }
  // The orb heals the first fighter of either side to touch it, the caster included (px.js @894532: `8==S.kind`
  // bypasses the team check); no teammate is assumed (the owner, 12-14: one-on-one only).
  if (m.effect === 'heal_ally') {
    const enemy = 'leaves a heal orb in front of it; the first fighter to touch the orb, it or you, heals up to 100 HP over 100 ticks';
    return { whatItDoes: enemy, enemy, menu: 'Leave a heal orb in front of you; the first fighter to touch it, you or the enemy, heals up to 100 HP over 100 ticks.' };
  }
  if (m.effect === 'grab') {
    const enemy = 'lunges and grabs you from up to 100 away: 65 if you are close, 50 from a spin and throw if farther';
    const menu = 'Lunge and grab the enemy from up to 100 away: 65 if you are close, 50 from a spin and throw if farther.';
    return { whatItDoes: enemy, enemy, menu };
  }
  if (m.effect === 'weapon') {
    const w = m.weaponId != null ? Object.values(weapons ?? {}).find((x) => x.id === m.weaponId) : null;
    const a = w?.attacks;
    const ice = a ? Object.values(a).some((x) => x.effect === 3) : false;
    const enemy = a?.normal
      ? `makes ${ice ? 'an ice weapon' : 'a weapon'} and holds it: ${a.normal.injury} a swing${a.run ? `, ${a.run.injury} running` : ''}${ice ? ', freezing you' : ''}`
      : (look ?? m.name);
    const s = swing ? swing(m.weaponId) : null;
    return { whatItDoes: enemy, enemy, menu: s ? `Swing damage ${s.damage}.` : '' };
  }
  if (m.effect === 'clone' && m.clones) {
    const enemy = `makes ${m.clones.count} copies of itself that fight on its side, ${m.clones.hp} HP each`;
    const menu = `Make ${m.clones.count} copies of yourself that fight on your side, ${m.clones.hp} HP each.`;
    return { whatItDoes: enemy, enemy, menu };
  }
  const fallback = look ?? m.name;
  return { whatItDoes: fallback, enemy: fallback, menu: `The game calls this move "${m.name}".` };
}

function utilityText(m, look, frames) {
  const mp = m.becomes === 'last_caught' ? (holdTransform(frames)?.mp ?? m.mp) : m.mp;
  return `${mp} MP: ${specialDesc(m, { frames, look }).enemy}.`;
}

function describe(m, chain, b, frames = null) {
  const look = lookOf(m, chain, b);
  if (m.kind === 'utility') return utilityText(m, look, frames);
  const guard = b?.cls === 'whirl' ? ''
    : ['strongest', 'piercing'].includes(b?.cls) ? ((m.bdefend ?? 0) > 30 ? ' Blocking it breaks your block.' : '')
    : m.breaksGuard ? ' A block does not stop it.'
    : (m.bdefend ?? 0) > 30 ? ' Blocking it breaks your block.'
    : m.breaksBlockAt ? ` A block holds against the hit${m.breaksBlockAt > 2 ? 's' : ''} before its ${m.breaksBlockAt === m.hits ? 'last' : nth(m.breaksBlockAt)}, which breaks it.`
    : ' A block stops it.';
  if (m.shield) {
    const d = specialDesc(m, { frames, look });
    const reach = m.reach ? `, reaching ${Math.round(m.reach / 5) * 5}` : '';
    const lands = m.hitTicks ? `, landing ${m.hitTicks} ticks after it starts` : '';
    return `${m.mp} MP: ${d.enemy}; ${damageText(m, b)}, stays for ${m.shield.ticks} ticks${reach}${lands}.${guard}`;
  }
  const inAir = m.leaps && m.followUp?.includes('attack') ? ', but only if it presses Attack in the air' : '';
  const fieldText = m.form === 'charge' ? groundFireText(chain) : '';
  const reach = m.kind === 'melee' && m.reach ? `, reaching ${Math.round(m.reach / 5) * 5}` : '';
  const lands = m.kind === 'melee' && m.hitTicks ? `, landing ${m.hitTicks} ticks after it starts` : '';
  return `${m.mp} MP: ${look}, ${damageText(m, b)}${inAir}${m.knocksDown ? ', knocking you down' : ''}${reach}${areaText(m, b)}${lands}`
    + `${m.element === 'ice' ? ', freezing you' : m.element === 'fire' ? ', setting you on fire' : ''}${ballVolley(m, b)}.`
    + `${b && b.cls !== 'thrown' ? ` ${ballText(b)}` : ''}${guard}${fieldText}`;
}

const kits = new Map();

function kitOf(id, name) {
  if (kits.has(id)) return kits.get(id);
  const profile = profileFor(name);
  const frames = framesFor(id);
  let kit = null;
  if (profile && frames) {
    const lines = [];
    const byFrame = new Map();
    const allyOnly = (x) => x.effect === 'heal_ally' || x.effect === 'teleport_to_ally';
    const followKey = { attack: 'a', jump: 'j', defend: 'd' };
    for (const m of profile.moves.filter((x) => x.category === 'special' && !x.needsWeapon && !allyOnly(x))) {
      const chain = chainOf(frames, m.entry);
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
        ],
        byFrame,
      };
    }
  }
  kits.set(id, kit);
  return kit;
}

export const enemyMoves = (t) => (t ? kitOf(t.id, t.name)?.lines ?? null : null);

export const enemyMoveNow = (t) => (t ? kitOf(t.id, t.name)?.byFrame.get(t.frame) ?? null : null);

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

export function ballNow(item) {
  const chain = chainAhead(item);
  const live = chain.filter((f) => (f.itr ?? []).length);
  if (!live.length) return null;
  const states = new Set(live.map((f) => f.state));
  const cls = live.some((f) => f.itr.some((it) => it.kind === 15 || it.kind === 16)) ? 'whirl'
    : states.has(3005) ? 'strongest' : states.has(3006) ? 'piercing' : states.has(18) ? 'flame'
    : chain.some((f) => f.state === 15) ? 'column' : states.has(3000) ? 'normal' : null;
  const chases = (item.hp ?? 1) > 0 && steers(item.id, framesFor(item.id), item.frame) ? ' that chases' : '';
  if (cls) return `${BALL_WORD[cls]}${chases}`;
  const owner = /^([a-z]+)_/.exec(index.find((r) => r.id === item.id)?.file ?? '')?.[1];
  const what = (live[0].name ?? '').replace(/_/g, ' ').trim();
  return owner && what ? `${owner[0].toUpperCase()}${owner.slice(1)}'s ${what}${chases}` : null;
}

export const ballSpent = (item) => !!item?.energy && !liveAhead(item).length;

const isHitItr = (b) => (b.kind === 0 && (b.injury ?? 0) > 0) || b.kind === 15 || b.kind === 16;

// Engine homing steering constants from px.js Olrd (@700300): accel & caps per hit_Fa mode.
const HOMING_SPEC = {
  1:  { ax: 0.85, maxVx: 13, az: 0.3, maxVz: 2.0, zDead: 7 },
  2:  { ax: 0.7,  maxVx: 14, az: 0.4, maxVz: 2.2, zDead: 5 },
  7:  { ax: 1.4,  maxVx: 14, az: 0.4, maxVz: 2.2, zDead: 5 },
  12: { ax: 0.7,  maxVx: 14, az: 0.4, maxVz: 2.2, zDead: 5 },
  14: { ax: 0.7,  maxVx: 14, az: 0.4, maxVz: 1.5, zDead: 5 },
};

const liveItrCache = new Map();
function hasLiveItrAhead(projId, frames, frameId) {
  const key = `${projId}:${frameId}`;
  if (liveItrCache.has(key)) return liveItrCache.get(key);
  let live = false;
  const seen = new Set();
  for (let id = frameId, hop = 0; hop < 24 && frames[id] && !seen.has(id); hop++) {
    seen.add(id);
    const fr = frames[id];
    if ((fr.itr ?? []).some(isHitItr)) { live = true; break; }
    const next = fr.next;
    if (typeof next !== 'number' || next === 0 || next === 1000) break;
    id = next === 999 ? 0 : Math.abs(next);
  }
  liveItrCache.set(key, live);
  return live;
}

export function ticksToMeet(shot, t, dir, lookahead = 90, { checkZ = false } = {}) {
  const frames = framesFor(shot.id);
  let n = shot.frame;
  if (!frames?.[n] || !hasLiveItrAhead(shot.id, frames, n)) return null;

  const tf = framesFor(t.id)?.[t.frame];
  const bdy = tf?.bdy?.[0];
  const fe = t.facing === 'left' ? -1 : 1;
  const [bodyLo, bodyHi] = bdy
    ? (() => {
        const a = t.x + fe * (bdy.x - (tf.centerx ?? 0));
        const b = t.x + fe * (bdy.x + bdy.w - (tf.centerx ?? 0));
        return a <= b ? [a, b] : [b, a];
      })()
    : [t.x, t.x];

  let sf = dir * ((frames[n].dvx ?? 0) < 0 ? -1 : 1);
  let x = shot.x;
  const hasZ = checkZ && Number.isFinite(shot.z) && Number.isFinite(t.z);
  let z = hasZ ? shot.z : 0;
  let hp = Number.isFinite(shot.hp) ? shot.hp : 500;
  let waited = Number.isFinite(shot.waiting) ? shot.waiting : 0;

  const initFa = frames[n].transitions?.Fa;
  let vx;
  if (Number.isFinite(shot.vx)) {
    vx = shot.vx;
  } else if (frames[n].dvx) {
    vx = sf * frames[n].dvx;
  } else if (HOMING_SPEC[initFa] || initFa === 10) {
    // Only homing / Fa=10 frames coast with dvx=0; non-homing dvx=0 frames (rising columns,
    // explosions, borning frames) are stationary — never mistake me's own walking speed
    // (shot.speed = was.range - now.range) for projectile velocity.
    const spd = shot.inFlight && Math.abs(shot.speed ?? 0) >= 1
      ? Math.abs(shot.speed)
      : (HOMING_SPEC[initFa]?.maxVx ?? 18);
    vx = dir * spd;
  } else {
    vx = 0;
  }
  let vz = hasZ && Number.isFinite(shot.vz) ? shot.vz : 0;
  const rawVzKnown = Number.isFinite(shot.vx);

  const boxOf = (fr, hit) => {
    const cx = fr.centerx ?? 0;
    return sf > 0
      ? [x + hit.x - cx, x + hit.x + hit.w - cx]
      : [x + cx - hit.x - hit.w, x + cx - hit.x];
  };

  const checkHit = (fr, willHome) => {
    const hit = fr.itr?.find(isHitItr);
    if (!hit) return 'none';
    const [boxLo, boxHi] = boxOf(fr, hit);
    const zHalf = hit.zwidth || 16;
    if (boxLo <= bodyHi && bodyLo <= boxHi) {
      if (!hasZ || Math.abs(z - t.z) < zHalf) return 'hit';
    }
    if (!willHome && ((vx > 0 && boxLo > bodyHi) || (vx < 0 && boxHi < bodyLo))) return 'past';
    return 'none';
  };

  // Tick 0: check current overlap before advancing (mirrors engine tg -> ZLbB -> q3 order).
  {
    const fr0 = frames[n];
    const r0 = checkHit(fr0, hp > 0 && steers(shot.id, frames, n));
    if (r0 === 'hit') return 0;
    if (r0 === 'past') return null;
  }

  for (let ticks = 1; ticks <= lookahead; ticks++) {
    const fr = frames[n];
    if (!fr) return null;
    const fa = fr.transitions?.Fa;
    const homingNow = !!HOMING_SPEC[fa] && hp > 0;
    const willHome = homingNow || (hp > 0 && steers(shot.id, frames, n));

    if (homingNow) {
      const sp = HOMING_SPEC[fa];
      if (t.x > x) vx += sp.ax;
      else if (t.x < x) vx -= sp.ax;
      if (vx > sp.maxVx) vx = sp.maxVx;
      if (vx < -sp.maxVx) vx = -sp.maxVx;
      if (hasZ) {
        if (t.z > z + sp.zDead) vz += sp.az;
        else if (t.z < z - sp.zDead) vz -= sp.az;
        if (vz > sp.maxVz) vz = sp.maxVz;
        if (vz < -sp.maxVz) vz = -sp.maxVz;
      }
      sf = vx > 0 ? 1 : -1;
    } else if (fa === 10) {
      vx = vx < 0 ? Math.max(-30, vx - 1.1) : Math.min(30, vx + 1.1);
      sf = vx > 0 ? 1 : -1;
    } else if (fr.dvx) {
      vx = sf * fr.dvx;
    }

    x += vx;
    if (hasZ) {
      const j = fr.transitions?.j ?? 0;
      const drift = j > 0 ? j - 50 : 0;
      const stepVz = rawVzKnown || Math.abs(shot.vz ?? 0) > 0.01 || homingNow ? vz : vz + drift;
      z += stepVz;
    }

    const res = checkHit(fr, willHome);
    if (res === 'hit') return ticks;
    if (res === 'past') return null;

    const drain = fr.transitions?.a ?? 0;
    if (drain > 0) {
      hp = Math.max(0, hp - drain);
      if (hp <= 0) {
        const to = fr.transitions?.d ?? 0;
        if (frames[to]) {
          n = to;
          waited = 0;
          if (!hasLiveItrAhead(shot.id, frames, n)) return null;
          continue;
        }
      }
    }
    if (++waited > (fr.wait ?? 0)) {
      waited = 0;
      const next = fr.next;
      if (!next || next === 1000) return null;
      const target = next === 999 ? 0 : next < 0 ? -next : next;
      if (next < 0) sf = -sf;
      if (!frames[target]) return null;
      n = target;
      if (!hasLiveItrAhead(shot.id, frames, n)) return null;
    }
  }
  return null;
}
