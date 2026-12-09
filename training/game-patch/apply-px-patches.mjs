import { readFileSync, writeFileSync, copyFileSync, existsSync } from 'node:fs';
const file = process.argv[2];
const hunks = JSON.parse(readFileSync(new URL('./px-patches.json', import.meta.url), 'utf8'));
let t = readFileSync(file, 'utf8');
let bad = 0;
for (const h of hunks) {
  const n = t.split(h.find).length - 1;
  const done = t.split(h.replace).length - 1;
  console.log(`${h.why}: found ${n}${done ? `, already applied ${done}` : ''}`);
  if (n !== 1 && !done) bad++;
}
if (bad) { console.log(`${bad} hunk(s) not found exactly once; nothing written`); process.exit(1); }
if (!existsSync(`${file}.orig`)) copyFileSync(file, `${file}.orig`);
for (const h of hunks) if (t.includes(h.find)) t = t.replace(h.find, () => h.replace);
writeFileSync(file, t);
console.log('patched');
