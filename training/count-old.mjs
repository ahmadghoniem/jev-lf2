import { fileURLToPath as repoPath } from 'node:url';
const REPO = repoPath(new URL('../', import.meta.url)).split(String.fromCharCode(92)).join('/').replace(/[/]$/, '');
import { readdirSync, readFileSync, existsSync } from 'node:fs';
const { aliasAction } = await import('../src/lf2data/move-names.mjs');
const R = `${REPO}/runs`;
const TEN = new Set(['Henry', 'Woody', 'Davis', 'Louis', 'Firen', 'Freeze', 'Dennis', 'Deep', 'John', 'Rudolf']);
const JOHN_CAST = new Set([270, 273, 274, 275, 276, 277]);
const c = { games: 0, tenGames: 0, brokenDefendTicks: 0, brokenDefendStarts: 0, castTicks: 0, castBallStarts: 0, lyingFireStarts: 0 };
for (const d of readdirSync(R).filter((x) => /^2026-/.test(x) && x < '2026-10-22')) {
  const mf = `${R}/${d}/manifest.json`, tf = `${R}/${d}/ticks.jsonl`; if (!existsSync(mf) || !existsSync(tf)) continue;
  let m; try { m = JSON.parse(readFileSync(mf, 'utf8')); } catch { continue; } c.games++;
  const first = readFileSync(tf, 'utf8').split('\n', 1)[0]; let vs = m.vs; try { vs = vs || JSON.parse(first).threats?.[0]?.name; } catch {}
  if (!TEN.has(m.character) || !TEN.has(vs)) continue; c.tenGames++;
  let prev = null;
  for (const l of readFileSync(tf, 'utf8').split('\n')) {
    if (!l) continue; let t; try { t = JSON.parse(l); } catch { continue; }
    const me = t.me, th = t.threats?.[0]; if (!me || !th) continue;
    const model = !String(t.source || '').startsWith('reflex') && t.source !== 'idle';
    const start = model && prev?.action !== t.action;
    if ([112, 113, 114].includes(me.frame) && t.action === 'defend' && model) { c.brokenDefendTicks++; if (start) c.brokenDefendStarts++; }
    if (th.name === 'John' && JOHN_CAST.has(th.frame)) { c.castTicks++; const act = aliasAction(me.name, t.action || ''); if (start && /ball|shoot|blast|chase|arrow|energy_disk/.test(act)) c.castBallStarts++; }
    prev = t;
  }
}
console.log(c);
