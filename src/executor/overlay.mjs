
import { readFileSync } from 'node:fs';
import { classPrototype } from '../state/entities.mjs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const PAGE = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'overlay.page.js'), 'utf8');

export function createOverlay(cdp, { enabled = true, minIntervalMs = 100 } = {}) {
  let installed = false;
  let last = 0;

  return {
    get enabled() { return enabled; },

    async install() {
      if (!enabled) return false;
      await cdp.evaluate(PAGE);
      try {
        const proto = await classPrototype(cdp, 'Sh7E');
        const q = await cdp.send('Runtime.queryObjects', { prototypeObjectId: proto });
        await cdp.send('Runtime.callFunctionOn', { objectId: q.result.objects.objectId,
          functionDeclaration: 'function () { window.__jevGameRef = this[0]; }' });
      } catch {   }
      installed = true;
      return true;
    },

    // Keeps the note box shut while the harness itself pauses the game to restart the round.
    async restarting(on) {
      if (installed) await cdp.evaluate(`window.__jevRestarting = ${!!on}`);
    },

    async update(data, { force = false } = {}) {
      if (!installed) return null;
      const now = Date.now();
      if (!force && now - last < minIntervalMs) return null;
      last = now;
      try {
        return await cdp.evaluate(`window.__jev && window.__jev(${JSON.stringify(data)})`) ?? null;
      } catch {
        installed = false;
        return null;
      }
    },

    async remove() {
      if (!installed) return;
      await cdp.evaluate("document.getElementById('jev-overlay')?.remove();"
        + "document.getElementById('jev-overlay-style')?.remove(); document.getElementById('jev-subpick')?.remove();"
        + " document.getElementById('jev-keys')?.remove();"
        + ' window.__jevNoteCleanup?.();'
        + 'delete window.__jev; delete window.__jevGameRef; delete window.__jevRestarting;');
      installed = false;
    },
  };
}
