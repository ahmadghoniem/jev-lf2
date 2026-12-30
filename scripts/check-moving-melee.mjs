// node scripts/check-moving-melee.mjs
// movingMelee must travel like playStrike in src/lf2data/profile.mjs: speed is set once on
// entering a frame, integrated once per tick, and landing snaps height and vertical speed
// to 0. An empty threat list is ungraded. The stored move.travel is playStrike's result.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { damagingItr } from '../src/lf2data/frames.mjs';
import { framesFor, idFor, profileFor } from '../src/lf2data/tables.mjs';
import { meleeCourse, movingMelee } from '../training/build-probes.mjs';

const BASE = ['Deep', 'John', 'Henry', 'Rudolf', 'Louis', 'Firen', 'Freeze', 'Dennis', 'Woody', 'Davis'];

function chainFrom(frames, entry, maxDepth = 40) {
  const out = [];
  const seen = new Set();
  for (let id = entry; out.length < maxDepth && frames[id] && !seen.has(id);) {
    seen.add(id);
    const frame = frames[id];
    out.push(frame);
    if (frame.next <= 0 || frame.next >= 999) break;
    id = frame.next;
  }
  return out;
}

// Same chain strikeOf walks: the entry, a follow-up attack when the move has one,
// and a held loop twice more when the tail drains mp.
function strikeFrames(frames, move) {
  const chain = chainFrom(frames, move.entry);
  const follow = move.followUp?.length > 0;
  const walked = follow ? chainFrom(frames, chain.at(-1)?.transitions?.a) : chain;
  // Our keys press the second Attack at once: the frame that takes it lasts one tick, and the one it opens loses its first.
  const first = follow && !(walked[0].itr ?? []).some((i) => i.injury > 0) ? { ...walked[0], wait: walked[0].wait - 1 } : walked[0];
  const base = follow ? [...chain.slice(0, -1), { ...chain.at(-1), wait: 0 }, first, ...walked.slice(1)] : walked;
  const tail = follow ? walked : chain;
  const back = Math.abs(tail.at(-1)?.next ?? 0);
  const at = tail.findIndex((frame) => frame.id === back);
  const loop = at < 0 ? null : tail.slice(at);
  const drain = loop?.reduce((sum, frame) => sum + (frame.mp < 0 ? -frame.mp : 0), 0) ?? 0;
  return loop && drain ? [...base, ...loop, ...loop] : base;
}

// Independent copy of playStrike's motion (profile.mjs), not a call into meleeCourse.
function profileCourse(frames) {
  let x = 0, y = 0, vx = 0, vy = 0, tick = 0;
  const points = [];
  for (const frame of frames) {
    if (frame.dvx > 500) vx = frame.dvx - 550;
    else if (frame.dvx > vx && frame.dvx > 0) vx = frame.dvx;
    else if (frame.dvx < 0 && frame.dvx < vx) vx = frame.dvx;
    if (frame.dvy) vy = frame.dvy;
    for (let w = 0; w <= frame.wait; w++, tick++) {
      points.push({ tick, x, y, frame: frame.id });
      x += vx;
      if (y < 0 || vy < 0) {
        y += vy;
        vy += 1.7;
        if (y >= 0) { y = 0; vy = 0; }
      } else {
        vx = vx > 0 ? Math.max(0, vx - 1) : Math.min(0, vx + 1);
      }
    }
  }
  return { points, travel: Math.round(x) };
}

const source = readFileSync(new URL('../training/build-probes.mjs', import.meta.url), 'utf8');
const movingBody = source.slice(source.indexOf('export function movingMelee'), source.indexOf('const packVerdicts'));
assert.match(movingBody, /if \(!foe\) return unknown\('no_foe'\)/);
assert.match(movingBody, /takeFrameSpeed\(frame, vx, vy\)/);
assert.match(movingBody, /stepMelee\(0, y, vx, vy\)/);
assert.doesNotMatch(movingBody, /vy \+ frame\.dvy/);
assert.doesNotMatch(movingBody, /if \(y > 0/);

const close = (a, b) => Math.abs(a - b) < 1e-9;
const firstHit = (frames, points) => points.find((point) => damagingItr(frames[point.frame]).length > 0);

for (const threats of [undefined, null, []]) {
  const grade = movingMelee('special_leap', {}, { threats }, {}, {}, []);
  assert.equal(grade.value, 'ungraded', `threats ${JSON.stringify(threats)} should be ungraded`);
  assert.equal(grade.reason, 'no_foe');
}
assert.equal(movingMelee('special_leap', {}, {}, {}, {}, []).value, 'ungraded');

const seen = [];
for (const name of BASE) {
  const profile = profileFor(name);
  const frames = framesFor(idFor(name));
  assert.ok(profile && frames, `missing data for ${name}`);
  const moves = profile.moves.filter((move) => move.category === 'special' && move.kind === 'melee'
    && (move.leaps || (move.travel ?? 0) > 0));
  for (const move of moves) {
    const list = strikeFrames(frames, move);
    const got = meleeCourse(list);
    const want = profileCourse(list);
    assert.equal(got.travel, move.travel, `${name} ${move.name} travel ${got.travel} != profile ${move.travel}`);
    assert.equal(want.travel, move.travel, `${name} ${move.name} oracle drifted from profile.mjs`);
    assert.equal(got.points.length, want.points.length, `${name} ${move.name} length`);
    for (let i = 0; i < want.points.length; i++) {
      const a = got.points[i], b = want.points[i];
      assert.ok(a.tick === b.tick && a.frame === b.frame && close(a.x, b.x) && close(a.y, b.y),
        `${name} ${move.name} tick ${b.tick} frame ${b.frame} got (${a.x}, ${a.y}) want (${b.x}, ${b.y})`);
    }
    const hit = firstHit(frames, got.points);
    assert.ok(hit, `${name} ${move.name} has no hit`);
    assert.equal(hit.tick, move.hitAt[0], `${name} ${move.name} first hit tick`);
    seen.push(`${name}:${move.name}`);
    if (name === 'Rudolf' && move.name === 'leap_attack') {
      assert.equal(hit.frame, 276);
      assert.ok(Math.abs(hit.x - 65) < 0.05 && Math.abs(hit.y - -18) < 0.05,
        `Rudolf leap frame 276 first hit at (${hit.x}, ${hit.y}), want about (65, -18)`);
    }
    if (name === 'Davis' && move.name === 'leap_attack') {
      // The second Attack is pressed on the first tick its frame shows, so the punch comes on the way up (63 of 66 leaps
      // that struck in the logs since 12-23 strike this early).
      assert.equal(hit.frame, 293);
      assert.ok(hit.y < 0, `Davis leap punch should hit in the air, got y ${hit.y}`);
    }
  }
}

assert.ok(seen.includes('Rudolf:leap_attack'));
assert.ok(seen.includes('Davis:leap_attack'));
assert.ok(seen.includes('Davis:dragon_punch'));
assert.ok(seen.includes('Deep:leap_attack'));
assert.ok(seen.length >= 10, `only ${seen.length} moving melee specials`);
console.log(`moving melee path: ok (${seen.length} specials)`);
