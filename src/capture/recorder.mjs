/**
 * Records the game window to `runs/<id>/game.mkv` while a run plays (`play.mjs --video`).
 *
 * ffmpeg grabs the screen area under the game window (gdigrab on `desktop`: grabbing the window
 * by title gives black frames, since the game draws on the GPU) and encodes on the GPU (NVENC),
 * so the harness and the game's CPU are left alone. The window must stay uncovered, which games
 * need anyway. Matroska, so a run killed mid-game still leaves a readable file. HEVC at cq 30:
 * a 30 s stretch re-encoded that way was 1.3 MB against 6.8 MB for H.264 at cq 23, with the
 * fighters, the HP bars and the panel as sharp (2026-10-18).
 *
 * Only the game picture and the Drex panel are grabbed (`captureArea`). The window's menu bar,
 * the page's title strip above the picture and the black bands around it are left out.
 *
 * gdigrab stamps frames with the wall clock, and ffmpeg prints the first one as `start:`. That
 * epoch is kept as `startMs`; a tick logged `t` ms into the run is at
 * `(manifest.startedAt + t - startMs) / 1000` s in the video (scripts/review-clips.mjs).
 */

import { spawn, execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const RECT_PS1 = join(dirname(fileURLToPath(import.meta.url)), 'window-rect.ps1');
const FPS = 30;
const WIDTH = 1280;
/** The game's own screen, in game pixels; the page scales it to the canvas width and centres it. */
const STAGE = { w: 794, h: 400 };
/** Spare pixels of the window kept around the picture, as the centring is off by 2-3. */
const PAD = 4;

/** The game window's client area in the coordinates gdigrab reads: `{ x, y, w, h }`. */
export function gameWindowRect() {
  const out = execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', RECT_PS1],
    { encoding: 'utf8' }).trim();
  const [x, y, w, h] = out.split(/\s+/).map(Number);
  // Even sizes, for the encoder.
  return { x, y, w: w - (w % 2), h: h - (h % 2) };
}

/**
 * The part of the window to grab, `{ x, y, w, h }` in gdigrab's coordinates, and where the game
 * picture lands in the scaled video, `picture`. The page is read over CDP: its viewport sits at
 * the bottom of the client area (the menu bar above it), the canvas fills the viewport's height,
 * and the game picture is the canvas width at the stage's shape, centred in it (measured on the
 * 2026-10-17 recordings: picture 50-976 of a 1031 px canvas, 1834 wide). The Drex panel sits in
 * the viewport's bottom-left corner, partly outside the picture, so the area takes it in too.
 * Without CDP, or with no canvas, the whole client area as before.
 */
async function captureArea(cdp, rect) {
  const page = cdp && await cdp.evaluate(`(() => {
    const c = [...document.querySelectorAll('canvas')].map((e) => e.getBoundingClientRect())
      .sort((a, b) => b.width * b.height - a.width * a.height)[0];
    const p = document.getElementById('jev-overlay')?.getBoundingClientRect();
    return JSON.stringify({ iw: innerWidth, ih: innerHeight, c: c && { x: c.x, y: c.y, w: c.width, h: c.height },
                            p: p && p.width ? { x: p.x, bottom: p.bottom } : null });
  })()`).then(JSON.parse).catch(() => null);
  const whole = { x: rect.x, y: rect.y, w: rect.w, h: rect.h };
  if (!page?.c) return { area: whole, picture: null };
  const k = rect.w / page.iw;                       // capture px per CSS px
  const top0 = rect.y + rect.h - page.ih * k;       // the viewport's top, under the menu bar
  const picH = page.c.w * STAGE.h / STAGE.w;
  const pic = { x: page.c.x, y: page.c.y + (page.c.h - picH) / 2, w: page.c.w, h: picH };
  const left = Math.min(pic.x, page.p?.x ?? Infinity) - PAD;
  const right = pic.x + pic.w + PAD;
  const top = pic.y - PAD;
  const bottom = Math.max(pic.y + pic.h, page.p?.bottom ?? 0) + PAD;
  const even = (v) => v - (v % 2);
  const x = Math.max(rect.x, Math.round(rect.x + left * k));
  const y = Math.max(rect.y, Math.round(top0 + top * k));
  const area = { x, y, w: even(Math.min(rect.x + rect.w, Math.round(rect.x + right * k)) - x),
                 h: even(Math.min(rect.y + rect.h, Math.round(top0 + bottom * k)) - y) };
  const s = WIDTH / area.w;                         // video px per capture px
  const picture = { x: Math.round((rect.x + pic.x * k - area.x) * s), y: Math.round((top0 + pic.y * k - area.y) * s),
                    w: Math.round(pic.w * k * s), h: Math.round(pic.h * k * s) };
  return { area, picture };
}

/**
 * Starts recording. Resolves once ffmpeg has printed its start time, with `stop()` to end the
 * file and the details the manifest keeps. `cdp` (the game page) lets it grab only the picture
 * and the panel; install the panel first.
 */
export async function startRecording(runDir, { cdp } = {}) {
  const rect = gameWindowRect();
  const { area, picture } = await captureArea(cdp, rect);
  const size = { w: WIDTH, h: 2 * Math.round(area.h * WIDTH / area.w / 2) };
  const file = join(runDir, 'game.mkv');
  const ff = spawn('ffmpeg', ['-hide_banner', '-nostats',
    '-f', 'gdigrab', '-framerate', String(FPS), '-draw_mouse', '0',
    '-offset_x', String(area.x), '-offset_y', String(area.y), '-video_size', `${area.w}x${area.h}`,
    '-i', 'desktop', '-vf', `scale=${size.w}:${size.h}`,
    '-c:v', 'hevc_nvenc', '-preset', 'p4', '-cq', '30', '-g', String(FPS), '-y', file],
  { stdio: ['pipe', 'ignore', 'pipe'] });

  let log = '';
  const startMs = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`ffmpeg printed no start time: ${log.slice(-400)}`)), 10_000);
    ff.stderr.on('data', (d) => {
      log += d;
      const m = log.match(/start: (\d+\.\d+)/);
      if (m) { clearTimeout(timer); resolve(Math.round(Number(m[1]) * 1000)); }
    });
    ff.on('exit', (code) => { clearTimeout(timer); reject(new Error(`ffmpeg exited ${code}: ${log.slice(-400)}`)); });
  });
  const exited = new Promise((r) => ff.on('exit', r));

  return {
    info: { file: 'game.mkv', startMs, fps: FPS, rect: area, size, ...(picture && { picture }) },
    /** Asks ffmpeg to finish the file ('q'), and kills it if it has not after 5 s. */
    async stop() {
      if (ff.exitCode !== null) return;
      ff.stdin.write('q');
      const timer = setTimeout(() => ff.kill(), 5000);
      await exited;
      clearTimeout(timer);
    },
  };
}
