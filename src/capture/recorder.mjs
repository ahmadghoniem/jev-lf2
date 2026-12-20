
import { spawn, execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const RECT_PS1 = join(dirname(fileURLToPath(import.meta.url)), 'window-rect.ps1');
const FRONT_PS1 = join(dirname(fileURLToPath(import.meta.url)), 'window-front.ps1');

function windowFront(mode) {
  try {
    const out = execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', FRONT_PS1, '-Mode', mode],
      { encoding: 'utf8' }).trim();
    const m = out.match(/(\d+) of (\d+) points covered/);
    return m ? { covered: Number(m[1]), of: Number(m[2]) } : null;
  } catch { return null; }
}
const FPS = 30;
const WIDTH = 1280;
const STAGE = { w: 794, h: 400 };
const PAD = 4;

function gameWindowRect() {
  const out = execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', RECT_PS1],
    { encoding: 'utf8' }).trim();
  const [x, y, w, h] = out.split(/\s+/).map(Number);
  return { x, y, w: w - (w % 2), h: h - (h % 2) };
}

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
  const k = rect.w / page.iw;
  const top0 = rect.y + rect.h - page.ih * k;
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
  const s = WIDTH / area.w;
  const picture = { x: Math.round((rect.x + pic.x * k - area.x) * s), y: Math.round((top0 + pic.y * k - area.y) * s),
                    w: Math.round(pic.w * k * s), h: Math.round(pic.h * k * s) };
  return { area, picture };
}

export async function startRecording(runDir, { cdp } = {}) {
  const front = windowFront('on');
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
    info: { file: 'game.mkv', startMs, fps: FPS, rect: area, size, ...(picture && { picture }), coveredAtStart: front },
    async stop() {
      if (ff.exitCode !== null) return;
      this.info.coveredAtEnd = windowFront('check');
      ff.stdin.write('q');
      const timer = setTimeout(() => ff.kill(), 5000);
      await exited;
      clearTimeout(timer);
    },
  };
}
