
import { writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { connect } from '../src/cdp/client.mjs';
import { arg } from '../src/cli.mjs';

const keys = (arg('keys', '') || '').split(',').filter(Boolean);
const gap = Number(arg('gap', 350));
const wait = Number(arg('wait', 600));

const cdp = await connect();
for (const k of keys) { await cdp.key(k, { holdMs: 120 }); await sleep(gap); }
await sleep(wait);
const r = await cdp.send('Page.captureScreenshot', { format: 'png' });
if (!r.result?.data) { console.log('no screenshot data', JSON.stringify(r).slice(0, 300)); }
else { const out = arg('out', 'runs/shot.png'); writeFileSync(out, Buffer.from(r.result.data, 'base64')); console.log('wrote', out, r.result.data.length, 'b64 chars'); }
await cdp.close();
