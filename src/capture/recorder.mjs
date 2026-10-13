/**
 * Records the game window to `runs/<id>/game.mkv` while a run plays (`play.mjs --video`).
 *
 * ffmpeg grabs the screen area under the game window (gdigrab on `desktop`: grabbing the window
 * by title gives black frames, since the game draws on the GPU) and encodes on the GPU (NVENC),
 * so the harness and the game's CPU are left alone. The window must stay uncovered, which games
 * need anyway. Matroska, so a run killed mid-game still leaves a readable file.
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

/** The game window's client area in the coordinates gdigrab reads: `{ x, y, w, h }`. */
export function gameWindowRect() {
  const out = execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', RECT_PS1],
    { encoding: 'utf8' }).trim();
  const [x, y, w, h] = out.split(/\s+/).map(Number);
  // Even sizes, for the encoder.
  return { x, y, w: w - (w % 2), h: h - (h % 2) };
}

/**
 * Starts recording. Resolves once ffmpeg has printed its start time, with `stop()` to end the
 * file and the details the manifest keeps.
 */
export async function startRecording(runDir) {
  const rect = gameWindowRect();
  const file = join(runDir, 'game.mkv');
  const ff = spawn('ffmpeg', ['-hide_banner', '-nostats',
    '-f', 'gdigrab', '-framerate', String(FPS), '-draw_mouse', '0',
    '-offset_x', String(rect.x), '-offset_y', String(rect.y), '-video_size', `${rect.w}x${rect.h}`,
    '-i', 'desktop', '-vf', `scale=${WIDTH}:-2`,
    '-c:v', 'h264_nvenc', '-preset', 'p1', '-cq', '23', '-g', String(FPS), '-y', file],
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
    info: { file: 'game.mkv', startMs, fps: FPS, rect },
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
