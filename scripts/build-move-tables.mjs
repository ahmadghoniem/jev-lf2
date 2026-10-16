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

// px.js starts every frame from the file's default_centerx before reading the
// frame's own fields, so a frame that gives none stands there. Filled in here
// so every reach measured from a frame's centre, at build time or from
// build/ at run time, uses where the fighter really stands (2026-10-16).
for (const { header, frames } of parsed.values()) {
  if (header.default_centerx == null) continue;
  for (const frame of frames.values()) frame.centerx ??= header.default_centerx;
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
    record.profile = buildProfile(header.name ?? name, frames, objects, reg.id);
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
