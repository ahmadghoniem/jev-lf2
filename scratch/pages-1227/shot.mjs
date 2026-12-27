// shot.mjs: opens block.html and offcam.html in headless Chrome, clicks through, reports errors and overflow, saves pictures in tmp/.
import { spawn } from 'node:child_process'; import { writeFileSync, mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
const D = 'C:/LF2-Remastered/jev-harness/scratch/pages-1227/', port = 9378; const p = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'shot-'))}`, 'about:blank'], { stdio: 'ignore' });
const Z = (ms) => new Promise((r) => setTimeout(r, ms)); let t; for (let i = 0; i < 40 && !t; i++) { await Z(250); try { t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === 'page'); } catch {} }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => ws.onopen = r); let id = 0; const w = {}; ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) w[m.id](m.result ?? m); else if (m.method === 'Runtime.exceptionThrown') console.log('ERROR', JSON.stringify(m.params.exceptionDetails).slice(0, 400)); };
const S = (method, params = {}) => new Promise((r) => { w[++id] = r; ws.send(JSON.stringify({ id, method, params })); }), E = async (x) => (await S('Runtime.evaluate', { expression: x, returnByValue: true })).result?.value;
await S('Runtime.enable'); await S('Page.enable');
for (const [f, n, wd] of [['gaps.html','phone',390],['gaps.html','wide',1000]]) { await S('Emulation.setDeviceMetricsOverride', { width: wd, height: 844, deviceScaleFactor: 1, mobile: wd < 500 }); await S('Page.navigate', { url: 'file:///' + D + f }); await Z(2500);
  console.log(n, 'overflow', await E('document.documentElement.scrollWidth-innerWidth'), await E("[...document.querySelectorAll('video')].map(v=>v.readyState+'/'+v.videoWidth).join()"));
  
  const N = await E("document.querySelectorAll('.panel').length"); for (let i = -1; i < N; i++) { await E(`(()=>{const p=document.querySelectorAll('.panel');let y=${i}<0?0:document.querySelector('.top').offsetHeight${f.includes('block') ? '' : ''};for(let k=0;k<${i};k++)y+=p[k].offsetHeight;scrollTo(0,y)})()`); await Z(300); const r = await S('Page.captureScreenshot', {}); writeFileSync(`${D}tmp/${n}-${i + 1}.png`, Buffer.from(r.data, 'base64')); } }
ws.close(); p.kill();
