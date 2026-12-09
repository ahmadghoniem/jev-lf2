import fs from 'node:fs';
import path from 'node:path';

const ROOT = 'C:/LF2-Remastered';
const GAME = `${ROOT}/LF2-Remastered(The Game)/resources/app`;
const OUT = `${ROOT}/jev-harness/training/research/catchup-1204.html`;
const REL = path.relative(path.dirname(OUT), `${GAME}/_res_pngs`).split(path.sep).join('/');

function spriteOf(name) {
  const txt = fs.readFileSync(`${GAME}/_res_data/${name}-r.txt`, 'utf8');
  const sheets = [...txt.matchAll(/file\((\d+)-(\d+)\)\s+sys\/(\S+)\s+w\s+(\d+)\s+h\s+(\d+)/g)].map((m) => ({ from: +m[1], to: +m[2], sheet: m[3], cw: +m[4], ch: +m[5] }));
  const rects = {};
  for (const s of sheets) {
    const j = JSON.parse(fs.readFileSync(`${GAME}/_res_pngs/sys/${s.sheet}.json`, 'utf8'));
    const png = fs.readFileSync(`${GAME}/_res_pngs/sys/${s.sheet}.png`);
    rects[s.sheet] = { frames: j.frames, w: png.readUInt32BE(16), h: png.readUInt32BE(20) };
  }
  return (pic) => {
    const s = sheets.find((x) => pic >= x.from && pic <= x.to);
    if (!s) return null;
    const r = rects[s.sheet];
    const key = Object.keys(r.frames).find((k) => k.endsWith(`${s.sheet}-${pic}.png`));
    const f = key && r.frames[key].frame;
    const src = key && r.frames[key].sourceSize;
    return f ? { url: `${REL}/sys/${s.sheet}.png`, x: f.x, y: f.y, w: f.w, h: f.h, sw: r.w, sh: r.h, res: (src?.h ?? f.h) / s.ch } : null;
  };
}

const want = {
  firen: [0, 255, 256, 257, 258, 259, 260],
  firen_flame: [50, 51, 52, 53, 54, 55, 56, 57],
  davis: [0, 20, 25, 26, 27, 28, 110],
  louis: [0, 19, 213, 216],
  freeze: [0, 7, 8, 110, 111, 235, 236, 237, 238, 239, 240],
  freeze_ball: [0, 1, 2, 3],
  woody: [0, 110, 111, 275, 276, 277, 278],
  weapon0: [0],
  weapon2: [0],
};
const S = {};
for (const [name, ids] of Object.entries(want)) {
  const F = JSON.parse(fs.readFileSync(`${ROOT}/jev-harness/build/${name}.json`, 'utf8')).frames;
  const sp = spriteOf(name);
  S[name] = {};
  for (const id of ids) {
    const f = F[id];
    if (!f) throw new Error(`${name} frame ${id} missing`);
    const r = sp(f.pic);
    if (!r) throw new Error(`${name} frame ${id} pic ${f.pic} has no sprite`);
    S[name][id] = { ...r, cx: f.centerx ?? r.w / r.res / 2, cy: f.centery ?? r.h / r.res, name: f.name };
  }
}

const html = fs.readFileSync(`${ROOT}/jev-harness/training/research/catchup-1204.tpl.html`, 'utf8')
  .replace('/*SPRITES*/null', JSON.stringify(S));
fs.writeFileSync(OUT, html);
console.log(`wrote ${OUT} (${(html.length / 1024).toFixed(0)} KB)`);
