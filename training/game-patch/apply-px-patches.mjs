// Applies our px.js changes (volume hotkeys ignore the harness keys, all fighters unlocked, no team shouts, boot without
// Steam) to a fresh game copy: node apply-px-patches.mjs <path/to/resources/app/px.js>. Keeps px.js.orig; refuses if a
// hunk is not found exactly once. Hunks: px-patches.json, extracted from our patched v2.14b px.js (each with 2
// statements of context). The Steam hunk turns the ownership gate's two failure branches into "continue", so Linux
// boxes boot to the menu with no Steam client; it changes no other game rule.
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
