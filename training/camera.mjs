// camera.mjs: where the game's camera stood in a saved game, so a rendered board says `on_screen: false` only when it is true.
// Games from 12-20 on log it. Older ones are rebuilt by the game's own rule (px.js J6av, findings.md F59): it aims 130 ahead of
// us (straight at us while we lie), less half its 794 width, inside the stage; speed = ((aim - left) / 14 + 5.38 x speed) / 7.
// A rematch keeps the last fight's camera, so a rebuilt one means nothing before tick 70 (council lf2-final-data, 12-26).
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BODY_HALF } from '../src/lf2data/frames.mjs';
import { framesFor, idFor } from '../src/lf2data/tables.mjs';

const RUNS = fileURLToPath(new URL('../runs/', import.meta.url));
const WIDTH = 794, AHEAD = 130, SETTLED = 70;

export function rebuildCamera(ticks, stageWidth) {
  const most = Math.max(0, stageWidth - WIDTH), out = new Map();
  let left = null, speed = 0, last = null;
  for (const t of ticks) {
    const me = t.me; if (!me || !Number.isFinite(me.x) || t.tick == null) continue;
    const lying = framesFor(me.id ?? idFor(me.name))?.[me.frame]?.state === 14;
    const aim = Math.min(Math.max(me.x + (lying ? 0 : me.facing === 'right' ? AHEAD : -AHEAD) - WIDTH / 2, 0), most);
    if (left == null) left = aim;
    else for (let i = Math.min(Math.max(t.tick - last, 1), 60); i > 0; i--) {
      speed = ((aim - left) / 14 + 5.38 * speed) / 7;
      left = Math.min(Math.max(left + speed, 0), most);
    }
    last = t.tick;
    if (t.tick >= SETTLED) out.set(t.tick, { left, right: left + WIDTH, measured: false });
  }
  return out;
}

let cached = { run: null, at: new Map() };
export function cameraAt(run, tick, stageWidth) {
  if (cached.run !== run) {
    const file = `${RUNS}/${run}/ticks.jsonl`, ticks = [];
    if (existsSync(file)) for (const l of readFileSync(file, 'utf8').split('\n')) { if (l) try { ticks.push(JSON.parse(l)); } catch { /* cut line */ } }
    const measured = ticks.filter((t) => t.camera?.measured);
    cached = { run, at: measured.length ? new Map(measured.map((t) => [t.tick, t.camera]))
      : Number.isFinite(stageWidth) ? rebuildCamera(ticks, stageWidth) : new Map() };
  }
  return cached.at.get(Number(tick)) ?? null;
}

// How far his whole body stands outside the camera; null when the camera is not known there.
export const outsideBy = (camera, x) => (camera ? Math.max(camera.left - (x + BODY_HALF), (x - BODY_HALF) - camera.right) : null);
