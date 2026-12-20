
export const F = {
  hp: 'qe',
  darkHp: '$e',
  mp: 'je',
  hpMax: 'Ke',
  frame: 'Ts',
  waiting: 'waiting',
  facing: 'As',
  team: 'group',
  human: 'bo',
  guard: 'h3',
  holdTimer: 'i3',
  caughtSlot: 'qu',
  catcherSlot: 't3',
  fall: 'Xo',
  vx: 'Cs',
  vy: 'Xs',
  vz: 'vs',
  keyHistory: 'P3',
  held: 'dh',
  holder: 'e3',
  heldSlot: '_h',
  landingLoss: 'A3',
  turnedFrom: 'Mu',
  lastForm: 'ts',
  blink: 'es',
  owner: 'ls',
  parent: 'parent',
  preHitFrame: '$u',
  heal: 'S3',
  healTick: 'Gs',
  weaponHp: 'v3',
};

export const holderOf = (e) => (typeof e[F.held] !== 'number' ? undefined : e[F.held] < 0 ? e[F.holder] : null);

const READERS = {
  Dh: 'right+attack', Vh: 'left+attack', Eh: 'up+attack', wh: 'down+attack',
  mh: 'right+jump', Sh: 'left+jump', Fh: 'up+jump', bh: 'down+jump', yh: 'jump+attack',
};

export const MP_CAP = 500;

export const mpRegenPerSecond = (hp) => 10 * (1 + Math.floor((500 - Math.min(500, Math.max(0, hp))) / 100));

export const readFighter = (e) => ({
  slot: e.slot,
  name: e.name,
  id: e.id,
  x: e.x, y: e.y, z: e.z,
  hp: e[F.hp],
  darkHp: e[F.darkHp],
  hpMax: e[F.hpMax],
  mp: e[F.mp],
  frame: e[F.frame],
  waiting: e[F.waiting],
  facing: e[F.facing] === 0 ? 'right' : 'left',
  team: e[F.team],
  human: e[F.human] === true,
  alive: e[F.hp] > 0,
  guard: e[F.guard] ?? 0,
  holdTimer: e[F.holdTimer] ?? null,
  fall: e[F.fall] ?? null,
  vy: e[F.vy] ?? null,
  keyHistory: e[F.keyHistory] ?? null,
  lifted: (e[F.landingLoss] ?? 0) < 0,
  thrown: (e[F.landingLoss] ?? 0) > 0,
  landingLoss: e[F.landingLoss] ?? null,
  turnedFrom: e[F.turnedFrom] >= 0 ? e[F.turnedFrom] : null,
  lastForm: e[F.lastForm] >= 0 ? e[F.lastForm] : null,
  blink: e[F.blink] ?? 0,
  heal: Number.isFinite(e[F.heal]) ? e[F.heal] : null,
  healTick: Number.isFinite(e[F.healTick]) ? e[F.healTick] : null,
  owner: e[F.owner] ?? null,
  parent: e[F.parent] >= 0 ? e[F.parent] : null,
  readers: Object.fromEntries(Object.entries(READERS).map(([k, combo]) => [combo, e[k] ?? 0])),
});
