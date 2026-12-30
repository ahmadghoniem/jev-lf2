// build-flips-links.mjs: `strike_link` (the owner, 12-30: "do the links i like them"; "you use the enemy examples towards us as a refernce
// doesn't need to be us who's doing the move"). The second strike the game opens out of a first one, both halves: RAISES it where it hits, lowers it
// where it can't.
//   Woody   turning kick, frame 271 -> 70, `then_flip_kick`          Dennis   run attack, frame 89 -> 70, `then_super_punch`
//
// What decides it, and the question shows it (every such first strike in the logs since 10-18, scratch/final-1230/draft/timing/links.mjs):
//   he falls              when he lands, against the strike. Woody's comes 10 ticks after the question: "lands in 12" or more hit from 28 behind to 60
//                         ahead, "lands in 10" or less missed at every distance. Nobody Dennis knocked down was up until his strike.
//   he is dizzy, or his   he can't move away: in reach it hits. Out of reach means 85 or more away, mostly behind us: the turning kick ran past him.
//   guard is broken       A man standing still at that place must be out of reach too.
//   he blocks             nothing is taught (the owner, 12-30, "go ahead"): the strike costs him 7, not 70, but broke his guard in 9 of 11.
// Our own fighter often flips out of the computer's kick, at the same distance, height and landing time as when it hits. The question can't show that, so a
// moment in which he flips is no board at all.
//
// A: the link hit him in the log, or its replay on his logged way touches him started on the link's first tick or one later. B: it missed or was
// blocked in the log, or its replay misses by SPARE on both starts, or meets his guard. The replay agrees with 99 of 108 logged flip kicks.
// The question comes after the first strike landed and an answer of 3 ticks before the link opens: 6 ticks for Woody, where the enemy's new speed shows
// and the harness asks again (`linkAsk` in loop.mjs), 3 for Dennis, whose two fighters hang in the pause of the hit until then.
// Where that tick is not clean, the question really asked before the link opened serves, with its own arena.
// Any logged tick is a source, ours or the computer's (tick-arena.mjs, mirrored.mjs: the computer's fighter becomes "me").
// The two boards share the answer time, our own frame, the side he is on (unless he is out of reach) and, where they can, the enemy, MP and HP.
// Run: node training/build-flips-links.mjs --out <dir> [--split training/split-final.json]
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { studentAsk } from './engine-targets.mjs';
import { foeOf, tickArena, tickGame } from './tick-arena.mjs';
import { carriedPath, touches } from './carried-moves.mjs';
import { keptOut, runOrder } from './kept-out.mjs';
import { boardRefs } from './flip-partners.mjs';
import { framesFor, idFor } from '../src/lf2data/tables.mjs';
import { TAUGHT } from '../src/state/student.mjs';

const arg = (k, d = null) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const OUT = arg('out') ?? process.env.BUILD_DIR; if (!OUT) throw new Error('--out <dir> is required');
const split = JSON.parse(readFileSync(arg('split', 'training/split-final.json'), 'utf8')), VAL = new Set(split.val), KEPT_OUT = keptOut(split);
const LINKS = { Woody: { opens: 271, entry: 70, key: 'then_flip_kick', ask: 6 }, Dennis: { opens: 89, entry: 70, key: 'then_super_punch', ask: 3 } };
const TARGET = { train: { Woody: 26, Dennis: 10 }, dev: { Woody: 6, Dennis: 3 } }, PER_RUN = 2;
const ANSWER = 3, SPARE = 25, HURT = 20, ON_LINE = 14, FAR = 85, BEHIND = 40, GRAVITY = 1.7;
const hot = (h) => h.frame.itr?.some((b) => b.kind === 0 && b.injury > 0);
// Ticks from the question to the strike, started on the link's first tick.
for (const [who, L] of Object.entries(LINKS)) L.strikeIn = L.ask + 1 + carriedPath(idFor(who), L.entry).hitters.find(hot).tick;
const OPEN = new Set(['dizzy', 'broken_guard', 'staggered']);
// May be on one board alone (check-data.py): the trainer reads the options both have. Only a dizzy enemy can be grabbed.
const MOVES = new Set(['run_in', 'close_in', 'jump_back', 'line_up', 'grab', 'punch']);
const funnel = {}, count = (k) => { funnel[k] = (funnel[k] ?? 0) + 1; };

// The last question asked within `ask` + 1 ticks before the link opened at tick `open`.
function realAsk(run, open, ask) {
  let best = null;
  for (const l of existsSync(`runs/${run}/judgements.jsonl`) ? readFileSync(`runs/${run}/judgements.jsonl`, 'utf8').split('\n') : []) {
    let j; try { j = JSON.parse(l); } catch { continue; }
    if (j.arena?.me && j.arena.threats?.length === 1 && j.tick >= open - ask - 1 && j.tick < open && !(best?.tick >= j.tick)) best = { tick: j.tick, arena: { ...j.arena, answerTicks: ANSWER } };
  }
  return best;
}

function momentsOf(run) {
  const out = [], game = tickGame(run); if (!game) return out;
  const T = game.ticks;
  for (const mirror of [false, true]) {
    const who = mirror ? game.foe : game.me, foe = mirror ? game.me : game.foe, L = LINKS[who]; if (!L) continue;
    const me = (t) => (mirror ? t?.threats?.[0] : t?.me), him = (t) => (mirror ? t?.me : t?.threats?.[0]), G = framesFor(idFor(foe));
    const xOf = (t, f) => (f === t.me ? f.x : f.x ?? t.me.x + f.dx);
    // Where the log has him `k` ticks after tick i; on our line, since being off it is left out.
    const at = (i, k) => { const t = T[i + k], f = him(t); if (!f || !G[f.frame]) return null;
      const y = f.y ?? (mirror ? -(t.threats[0].dy ?? 0) : (t.me.y ?? 0) + (f.dy ?? 0));
      return { id: idFor(foe), frame: G[f.frame], dir: f.facing === 'right' ? 1 : -1, x: xOf(t, f), y, z: 0 }; };
    const ASK = L.ask;
    for (let i = ASK + 1; i + 20 < T.length; i++) {
      if (me(T[i])?.frame !== L.opens || me(T[i - 1])?.frame === L.opens) continue;
      const clean = tickArena(game, i - ASK, ANSWER, { mirror }), real = clean || mirror ? null : realAsk(run, T[i].tick, ASK), a = clean ?? real?.arena, off = real ? T[i].tick - real.tick : ASK; if (!a) { count(`${who}: no clean tick (a shot, a weapon in hand)`); continue; }
      const foe0 = a.threats[0], dir = a.me.facing === 'right' ? 1 : -1, x = (foe0.x - a.me.x) * dir, ticks = [...Array(16).keys()], doings = ticks.map((k) => G[him(T[i + k])?.frame]?.state);
      const flipped = ticks.slice(0, 12).some((k) => /^flip/.test(him(T[i + k])?.doing ?? ''));
      if (foe0.zGap > ON_LINE || Math.abs(T[i + 5]?.threats?.[0]?.dz ?? 0) > ON_LINE) { count(`${who}: off the line`); continue; }
      const start = [1, 2, 3, 4, 5].find((k) => me(T[i + k])?.frame === L.entry);
      let lost = 0; if (start) for (let k = start + 1; k < start + 14; k++) lost = Math.max(lost, (him(T[i + k - 1])?.hp ?? 0) - (him(T[i + k])?.hp ?? 0));
      const hitters = (s) => { const f = me(T[i + s - 1]); return f ? carriedPath(idFor(who), L.entry, { x: xOf(T[i + s - 1], f), dir, stageWidth: game.stage.stageWidth }).hitters.filter(hot) : []; };
      const meets = (s, spare = 0) => touches(hitters(s), (n) => at(i, s + n), spare);
      const seen = [1, 2].every((s) => { const h = hitters(s); return h.length > 0 && h.every((p) => at(i, s + p.tick)); }); if (!seen) { count(`${who}: gone from the log`); continue; }
      const guards = [1, 2].map((s) => meets(s).map((n) => doings[s + n] === 7)), replay = guards.every((g) => g.length > 0);
      let kind = null, why = null;
      if (start === 1 && lost >= HURT) { kind = 'works'; why = `it hit him in the log for ${lost}`; }
      else if (guards.every((g) => g[0]) || (start === 1 && doings[start] === 7 && lost < HURT && lost > 0)) { kind = 'blocked'; why = start ? `he blocked it in the log and lost ${lost}` : 'its replay meets his guard'; }
      else if (start === 1 && lost < HURT && meets(1).length) { count(`${who}: the replay says it hits, the log not`); continue; }
      else if (replay && guards.flat().every((g) => !g)) { kind = 'works'; why = 'its replay touches him on his logged way, on time or a tick late'; }
      else if (![1, 2].some((s) => meets(s, SPARE).length)) { kind = 'misses'; why = start ? 'it missed him in the log' : `its replay on his logged way misses by ${SPARE}`; }
      // A flip decides nothing only when he lands before the strike anyway (`sorted`).
      if (flipped && (kind !== 'misses' || G[foe0.frame]?.state !== 12)) { count(`${who}: he flipped`); continue; }
      if (!kind) { count(`${who}: neither sure to hit nor to miss`); continue; }
      // Before 11-22 the log gives some landing times a tick or more off: his fall from the question on must be the one the log shows, by his height
      // up to the link, or by the tick on which he lies there.
      let y = foe0.y, v = foe0.vy, exact = true; for (let k = 1; k <= off; k++) { y += v; v += GRAVITY; const p = at(i, k - off); if (!p || Math.abs(p.y - y) > 2) exact = false; }
      const lies = [...Array(16).keys()].find((k) => G[him(T[i - off + k])?.frame]?.state === 14) ?? null;
      const standing = [1, 2].some((s) => touches(hitters(s), () => ({ id: idFor(foe), frame: G[0], dir: foe0.facing === 'right' ? 1 : -1, x: foe0.x, y: 0, z: 0 })).length > 0);
      out.push({ exact, lies, standing, strikeIn: L.strikeIn + off - ASK, run, tick: T[i - off].tick, event: `${run}:${mirror}:${i}`, who, foe, mirror, kind, why, x: Math.round(x), key: L.key, arena: a });
    }
  }
  return out;
}

// What the question says decides which moments serve: the reason must be on the board.
function sorted(m) {
  const q = studentAsk({ run: m.run, fighter: m.who }, { tick: m.mirror ? null : m.tick, arena: structuredClone(m.arena) }), t = q?.state.threats[0];
  if (!q?.options || !(m.key in q.options)) { count(`${m.who}: not on the menu`); return null; }
  if (q.state.danger?.length || q.state.own_projectiles?.length || t.on_screen === false) { count(`${m.who}: a danger, or off the camera`); return null; }
  const base = { ...m, ask: q, doing: t.doing, lands: t.lands_in_ticks ?? null };
  if (t.doing === 'falling') {
    if (!Number.isFinite(base.lands) || !(m.exact || (m.lies != null && Math.abs(m.lies - base.lands) <= 1))) { count(`${m.who}: falling, landing time not exact`); return null; }
    if (m.kind === 'works' && base.lands > m.strikeIn) return { ...base, group: 'falling' };
    if (m.kind === 'misses' && base.lands <= m.strikeIn) return { ...base, group: 'falling' };
  } else if (OPEN.has(t.doing) && m.kind === 'works') return { ...base, group: 'open' };
  if (m.kind === 'misses' && (Math.abs(m.x) >= FAR || m.x <= -BEHIND) && !m.standing && !['falling', 'knocked_down'].includes(t.doing)) return { ...base, group: 'out of reach' };
  count(`${m.who}: ${m.kind}, but the question does not show why (${t.doing}${base.lands == null ? '' : `, lands in ${base.lands}`})`); return null;
}

const pools = { train: [], dev: [] };
for (const run of runOrder(readdirSync('runs').filter((d) => /^2026-/.test(d) && d >= '2026-10-18' && !KEPT_OUT.has(d)))) {
  let meta; try { meta = JSON.parse(readFileSync(`runs/${run}/manifest.json`, 'utf8')); meta.vs ??= foeOf(run); } catch { continue; }
  if (meta.policy === 'force' || meta.character === meta.vs || !(LINKS[meta.character] || LINKS[meta.vs]) || !TAUGHT.has(meta.character) || !TAUGHT.has(meta.vs)) continue;
  pools[VAL.has(run) ? 'dev' : 'train'].push(...momentsOf(run).map(sorted).filter(Boolean));
}

const rows = { train: [], dev: [] }, table = {};
const diff = (x, y, at) => (JSON.stringify(x) === JSON.stringify(y) ? [] : x && y && typeof x === 'object' && typeof y === 'object'
  ? [...new Set([...Object.keys(x), ...Object.keys(y)])].flatMap((k) => diff(x[k], y[k], Array.isArray(x) ? `${at}[${k}]` : `${at}.${k}`)) : [at]);
const num = (v) => Number(String(v).split(' ')[0]);
for (const sp of ['train', 'dev']) for (const [who, want] of Object.entries(TARGET[sp])) {
  const pool = pools[sp].filter((m) => m.who === who), works = pool.filter((m) => m.kind === 'works'), fails = pool.filter((m) => m.kind !== 'works');
  const perRun = {}, spent = new Set(), used = {}, times = (k) => used[k] ?? 0, free = (m) => !spent.has(m.event) && (perRun[m.run] ?? 0) < PER_RUN; let made = 0;
  const partner = { falling: ['falling'], 'out of reach': ['open'] };
  // A knocked-down enemy against a dizzy one: Dennis's run attack does one or the other.
  const groupsFor = (B) => (who === 'Dennis' && B.group === 'falling' ? ['open'] : partner[B.group]);
  const unlike = (A, B) => (B.group === 'out of reach' ? 0 : Math.abs(A.x - B.x) + 120 * (A.x < 0 !== B.x < 0)) + 25 * (A.foe !== B.foe) + Math.abs(num(A.ask.state.me.mp) - num(B.ask.state.me.mp)) / 5 + Math.abs(num(A.ask.state.me.hp) - num(B.ask.state.me.hp)) / 10
    + Math.abs(num(A.ask.state.threats[0].hp) - num(B.ask.state.threats[0].hp)) / 20 + 15 * times(`A ${A.foe}`) + 30 * (A.arena.me.frame !== B.arena.me.frame);
  while (made < want) {
    let best = null;
    for (const B of fails) for (const A of works) {
      if (!free(A) || !free(B) || A.run === B.run || !groupsFor(B).includes(A.group)) continue;
      const names = [Object.keys(A.ask.options), Object.keys(B.ask.options)], odd = [...names[0].filter((k) => !names[1].includes(k)), ...names[1].filter((k) => !names[0].includes(k))];
      if (odd.some((k) => !MOVES.has(k))) continue;
      // The limit is on how unlike the two boards are; the turn-taking of groups and enemies only orders them.
      const apart = unlike(A, B), score = apart + 40 * times(B.group) + 15 * times(`B ${B.foe}`); if (apart <= 400 && (!best || score < best.score)) best = { A, B, score, shared: names[1].filter((k) => names[0].includes(k)) };
    }
    if (!best) break;
    const { A, B, shared } = best, side = (m) => ({ state: m.ask.state, instructions: m.ask.instructions, options: m.ask.options });
    const told = (m) => ({ run: m.run, tick: m.tick, mirrored: m.mirror, proof: m.why, he: m.doing, ahead: m.x, ...(m.lands != null && { lands_in: m.lands }) });
    rows[sp].push({ family: 'strike_link', variant: `${who}: ${B.group}`, id: `strike_link:${B.run}/${B.tick}`, run: B.run, names: { me: who, threats: [B.foe] }, ruled_out: [B.key], bad_side: 'B', verification: 'game log and frame replay',
      shared_options: shared, boards: boardRefs(A, B), evidence: { A: told(A), B: told(B) }, why: `A: ${A.why}. B: ${B.why}.`, A: side(A), B: side(B),
      diff: [...diff(A.ask.state, B.ask.state, 'state'), ...diff(A.ask.options, B.ask.options, 'options')] });
    for (const m of [A, B]) { spent.add(m.event); perRun[m.run] = (perRun[m.run] ?? 0) + 1; }
    for (const k of [`A ${A.foe}`, `B ${B.foe}`, B.group]) used[k] = times(k) + 1;
    made++;
  }
  const by = (l) => JSON.stringify(l.reduce((o, m) => ({ ...o, [m.group]: (o[m.group] ?? 0) + 1 }), {}));
  table[`${who} ${sp}`] = { pairs: made, works: by(works), fails: by(fails) };
}
mkdirSync(OUT, { recursive: true });
for (const s of ['train', 'dev']) writeFileSync(`${OUT}/flips-${s}-links.jsonl`, rows[s].map((r) => `${JSON.stringify(r)}\n`).join(''));
console.table(table); console.log(JSON.stringify(funnel, null, 1));
