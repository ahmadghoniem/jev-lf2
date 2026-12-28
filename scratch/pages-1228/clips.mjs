// clips.mjs: the clips of the behaviour page (12-28), cut with pages-1223/clip.mjs. [name, run, from, to, marked from, marked to]
import fs from 'node:fs'; import { cut } from '../pages-1223/clip.mjs'; import { spawnSync } from 'node:child_process';
const L = [['jump', '2026-12-23T01-07-32', 1119, 1200, 1131, 1140], ['flips', '2026-12-20T06-32-30', 676, 815, 688, 815], ['shot', '2026-12-23T00-28-01', 335, 372, 345, 356], ['land', '2026-12-23T00-36-27', 280, 345, 297, 306], ['field', '2026-12-20T06-35-25', 1600, 1690, 1648, 1656]];
L.push(['jumpb', '2026-12-23T00-49-55', 130, 190, 140, 150], ['jumpc', '2026-12-23T02-05-07', 462, 520, 471, 480]);
L.push(['boom', '2026-12-23T01-25-13', 1254, 1312, 1266, 1290]);
const D = 'scratch/pages-1228/clips/', only = process.argv.slice(2);
for (const [n, run, a, b, c, d] of L) { if (only.length && !only.includes(n)) continue; const o = `${D}${n}.mp4`; try { cut(run, a, b, o + '.big.mp4', [c, d]);
  const p = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', o + '.big.mp4', '-vf', 'scale=640:-2', '-an', '-c:v', 'libx264', '-crf', '31', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', o]); if (p.status) throw new Error(String(p.stderr)); fs.unlinkSync(o + '.big.mp4');
  spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', o, '-vf', "select='not(mod(n,12))',scale=320:-2,tile=4x3", '-frames:v', '1', `${D}${n}.jpg`]); console.log(n, fs.statSync(o).size); } catch (e) { console.log(n, 'FAILED', e.message.slice(0, 200)); } }
