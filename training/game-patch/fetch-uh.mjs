// On the box: open the uploadhaven page in the desktop's Chromium, wait for the free-download button, click it, and let
// Chromium save the zip to /data/dl. Usage: node fetch-uh.mjs <page-url>
import { spawn } from 'node:child_process';
const url = process.argv[2];
const chrome = spawn('chromium', ['--remote-debugging-port=9333', '--user-data-dir=/data/dl/chrome', '--no-first-run',
  '--no-default-browser-check', url], { env: { ...process.env, DISPLAY: ':1' }, stdio: 'ignore', detached: true });
chrome.unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let page;
for (let i = 0; i < 30 && !page; i++) {
  await sleep(1000);
  try { page = (await (await fetch('http://127.0.0.1:9333/json/list')).json()).find((t) => t.type === 'page'); } catch {}
}
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Browser.downloadProgress' || m.method === 'Page.downloadProgress') console.log(m.method, m.params.state, m.params.receivedBytes ?? ''); });
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Page.enable');
await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: '/data/dl', eventsEnabled: true });
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true })).result?.result?.value;
for (let i = 0; i < 60; i++) {
  await sleep(1000);
  const s = await ev(`(() => { const b = document.querySelector('button.uh-dl-btn-free, #submitFree, .downloadForm button'); return b ? (b.disabled ? 'disabled' : 'ready:' + b.className) : 'none:' + document.title; })()`);
  if (i % 5 === 0) console.log(i, s);
  if (s?.startsWith('ready')) { console.log('click'); await ev(`document.querySelector('button.uh-dl-btn-free, #submitFree, .downloadForm button').click()`); break; }
}
await sleep(15000);
console.log('title after click:', await ev('document.title'), await ev('location.href'));
setTimeout(() => process.exit(0), 600000);
