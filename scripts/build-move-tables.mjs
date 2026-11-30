/**
 * Parses every _res_data file and writes the tables the harness runs on:
 * per-object frames, weapon damage tables, and a fighting profile for each
 * character.
 *
 *   node scripts/build-move-tables.mjs [--json]
 */
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDataFile } from '../src/lf2data/parse.mjs';
import { buildProfile, buildObjectIndex } from '../src/lf2data/profile.mjs';
import { has } from '../src/cli.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = 'C:/LF2-Remastered/LF2-Remastered(The Game)/resources/app/_res_data';
const OUT_DIR = join(ROOT, 'build');

/** `id: 11  type: 0  file: _res_data/davis-r` — the object registry. */
function parseRegistry(text) {
  const rows = [];
  for (const line of text.split('\n')) {
    const m = /^id:\s*(\d+)\s+type:\s*(\d+)\s+file:\s*(\S+)/.exec(line.trim());
    if (m) rows.push({ id: Number(m[1]), type: Number(m[2]), file: `${basename(m[3])}.txt` });
  }
  return rows;
}

const registry = parseRegistry(readFileSync(join(DATA_DIR, '_data.txt'), 'utf8'));
const files = readdirSync(DATA_DIR).filter((f) => f.endsWith('-r.txt'));
mkdirSync(OUT_DIR, { recursive: true });

const parsed = new Map();   // file -> { header, frames }
for (const file of files) parsed.set(file, parseDataFile(readFileSync(join(DATA_DIR, file), 'utf8')));

// px.js starts every frame from the file's default_centerx and zeros, and
// every itr and opoint from zeros, before reading the fields the data gives,
// so a field the data leaves out has that value in the game. Filled in here so
// every reader of build/, at build time or at run time, sees the game's value
// (centres 2026-10-16; the rest 2026-10-22, when 128 fighter frames with no
// `wait` were read as lasting 2 ticks instead of 1). An itr's `injury` and
// `zwidth` are left out: the code tells a missing injury from a zero one, and
// the game reads a zwidth of 0 as 16 at hit time.
const FRAME_ZERO = ['state', 'wait', 'next', 'dvx', 'dvy', 'dvz'];
const ITR_ZERO = ['dvx', 'dvy', 'fall', 'arest', 'vrest', 'bdefend', 'effect'];
const OPOINT_ZERO = ['action', 'dvx', 'dvy', 'facing'];
const zero = (o, keys) => { for (const k of keys) o[k] ??= 0; };
// A frame named "-" takes the name of frame id-1 if the game has read that
// frame already (file order), as px.js does when it reads the file.
for (const { header, frames } of parsed.values()) {
  const read = new Map();
  for (const frame of frames.values()) {
    if (frame.name == null && read.has(frame.id - 1)) frame.name = read.get(frame.id - 1);
    read.set(frame.id, frame.name);
    if (header.default_centerx != null) frame.centerx ??= header.default_centerx;
    zero(frame, FRAME_ZERO);
    for (const it of frame.itr ?? []) zero(it, ITR_ZERO);
    for (const o of frame.opoint ?? []) zero(o, OPOINT_ZERO);
  }
}

// Object ids come from the registry, not from the files, which carry no id.
const byId = new Map();
for (const r of registry) {
  const p = parsed.get(r.file);
  if (p) byId.set(r.id, { header: { ...p.header, id: r.id, type: r.type }, frames: p.frames });
}
const objects = buildObjectIndex(byId);

const index = [];
const profiles = {};
let totalFrames = 0;

for (const [file, { header, frames }] of parsed) {
  const reg = registry.find((r) => r.file === file);
  totalFrames += frames.size;

  const name = file.replace(/-r\.txt$/, '');
  const record = {
    name: header.name ?? name,
    id: reg?.id ?? null,
    type: reg?.type ?? null,
    header,
    frames: Object.fromEntries(frames),
  };

  if (reg?.type === 0 && name !== 'template') {
    record.profile = buildProfile(header.name ?? name, frames, objects, reg.id, header);
    profiles[name] = record.profile;
  }

  writeFileSync(join(OUT_DIR, `${name}.json`), JSON.stringify(record, null, has('json') ? 2 : 0));
  index.push({ file: name, character: header.name ?? null, id: reg?.id ?? null, type: reg?.type ?? null,
               frames: frames.size, wsl: header.wsl.length });
}

writeFileSync(join(OUT_DIR, '_index.json'), JSON.stringify(index, null, 2));
writeFileSync(join(OUT_DIR, '_profiles.json'), JSON.stringify(profiles, null, 2));
writeFileSync(join(OUT_DIR, '_objects.json'), JSON.stringify(Object.fromEntries(objects), null, 2));

// Weapon damage lives in the weapon's own <wsl> table, not in the character's
// frames, so it is emitted separately for the executor to price at run time.
const weapons = {};
for (const [id, { header }] of byId) {
  if (!header.wsl?.length) continue;
  const byAttack = {};
  for (const row of header.wsl) byAttack[row.attack] = row;
  weapons[id] = { id, name: header.name, type: header.type, attacks: byAttack,
                  weaponHp: header.weapon_hp ?? null, dropHurt: header.weapon_drop_hurt ?? null };
}
writeFileSync(join(OUT_DIR, '_weapons.json'), JSON.stringify(weapons, null, 2));

console.log(`parsed ${files.length} files -> ${OUT_DIR}`);
console.log(`  frames ${totalFrames}`);
console.log(`  profiles ${Object.keys(profiles).length}, objects ${objects.size}\n`);

console.log(`  weapons with damage tables ${Object.keys(weapons).length}
`);
console.log('character       archetype  bare reach  cheapest ranged mp  basic attack');
for (const [file, p] of Object.entries(profiles).sort((a, b) => a[1].archetype.localeCompare(b[1].archetype) || a[0].localeCompare(b[0]))) {
  const basic = p.basicAttack ? `${p.basicAttack.kind} ${p.basicAttack.damage} dmg` : '-';
  console.log(
    `${(p.name ?? file).padEnd(15)} ${p.archetype.padEnd(10)} ${String(p.meleeReach).padStart(10)} ${String(p.cheapestRangedMp ?? '-').padStart(19)}  ${basic}`,
  );
}
