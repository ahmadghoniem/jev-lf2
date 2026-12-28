// air-clips.mjs: clips of jump attacks and leap attacks that hit or missed (12-28), from scratch/behaviour-1228/airstrict.json. [name, run, first tick, last tick]
import fs from 'node:fs'; import { cut } from '../pages-1223/clip.mjs'; import { spawnSync } from 'node:child_process';
const D = 'scratch/pages-1228/clips/', only = process.argv.slice(2), L = [
  ['lg1', '2026-12-23T01-22-28', 526, 545], ['lg2', '2026-12-23T01-47-36', 1787, 1804], ['lg3', '2026-12-27T19-02-53', 930, 950], ['lg4', '2026-12-27T18-59-25', 559, 577], ['lg5', '2026-12-23T02-25-13', 1133, 1158], ['lg6', '2026-12-23T01-12-42', 1047, 1068],
  ['lb1', '2026-12-26T14-53-54', 521, 526], ['lb2', '2026-12-23T01-47-36', 1159, 1176], ['lb3', '2026-12-23T02-09-31', 539, 558],
  ['jg1', '2026-12-23T01-57-39', 454, 470], ['jg2', '2026-12-26T14-55-33', 3442, 3446], ['jg3', '2026-12-23T01-54-30', 1279, 1287], ['jg4', '2026-12-23T02-19-53', 1087, 1104],
  ['jb1', '2026-12-23T01-53-22', 552, 565], ['jb2', '2026-12-27T18-57-56', 1047, 1059], ['jb3', '2026-12-26T14-53-54', 747, 761], ['jb4', '2026-12-23T01-23-53', 149, 160]];
for (const [n, run, a, b] of L) { if (only.length && !only.includes(n)) continue; const o = `${D}${n}.mp4`; try { cut(run, a - 14, b + 30, o + '.big.mp4', [a, b]);
  const p = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', o + '.big.mp4', '-vf', 'scale=640:-2', '-an', '-c:v', 'libx264', '-crf', '30', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', o]); if (p.status) throw new Error(String(p.stderr)); fs.unlinkSync(o + '.big.mp4');
  spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', o, '-vf', 'fps=3,scale=300:200:force_original_aspect_ratio=decrease,pad=300:200,tile=6x1', '-frames:v', '1', `${D}${n}.jpg`]); } catch (e) { console.log(n, 'FAILED', e.message.slice(0, 160)); } }
