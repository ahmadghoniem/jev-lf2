
const CLASSES = {
  entity: 'LWAh',
  frame: 'GDLT',
  bdy: '_IUN',
  wpoint: 'UNzS',
  bpoint: 'LFN6',
  itr: 'WlEE',
  cpoint: 'AkRS',
  opoint: 'Kahe',
  dataFile: 'TIJj',
  sprite: 'HJUP',
};

const IDENTITY = ['name', 'filename', 'id', 'type'];

export async function classPrototype(cdp, className) {
  const { vars } = await cdp.scopeVars();
  const cls = vars.find((p) => p.name === className)?.value;
  if (!cls?.objectId) throw new Error(`class ${className} not in script scope`);
  const own = (await cdp.getProps(cls.objectId)).result ?? [];
  const proto = own.find((p) => p.name === 'prototype')?.value;
  if (!proto?.objectId) throw new Error(`class ${className} has no prototype`);
  return proto.objectId;
}

export async function openEntityPool(cdp, className = CLASSES.entity) {
  const prototypeObjectId = await classPrototype(cdp, className);
  const q = await cdp.send('Runtime.queryObjects', { prototypeObjectId });
  const poolId = q.result?.objects?.objectId;
  if (!poolId) throw new Error(`queryObjects returned nothing for ${className}`);

  const unpack = (raw) => {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (Array.isArray(parsed)) return parsed;
    const list = parsed?.entities ?? [];
    if (Array.isArray(parsed?.hits)) Object.defineProperty(list, 'hits', { value: parsed.hits, enumerable: false });
    if (parsed?.hasHits) Object.defineProperty(list, 'hasHits', { value: true, enumerable: false });
    if (parsed?.screen != null) Object.defineProperty(list, 'screen', { value: parsed.screen, enumerable: false });
    return list;
  };

  const read = async () => {
    const r = await cdp.send('Runtime.callFunctionOn', {
      objectId: poolId,
      returnByValue: true,
      functionDeclaration: READ_LIVE,
      arguments: [{ value: IDENTITY }],
    });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.text);
    return unpack(r.result.result.value);
  };

  let sig = 0;
  const next = async (timeoutMs = 60) => {
    const r = await cdp.send('Runtime.callFunctionOn', {
      objectId: poolId,
      returnByValue: true,
      awaitPromise: true,
      functionDeclaration: READ_NEXT,
      arguments: [{ value: IDENTITY }, { value: sig }, { value: timeoutMs }],
    });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.text);
    const out = JSON.parse(r.result.result.value);
    sig = out.sig;
    return unpack(out.live);
  };

  return { read, next, poolId };
}

export const READ_LIVE = `function (identity) {
  const game = typeof FouV !== 'undefined' && FouV._ ? FouV._ : null;
  const screen = game && typeof game.J0 === 'number' ? game.J0 : null;
  const hasHits = typeof Sh7E !== 'undefined' && Array.isArray(Sh7E._hits);
  const hits = hasHits && Sh7E._hits.length ? Sh7E._hits.splice(0, Sh7E._hits.length) : [];
  // px.js runs the fight loop only on screen 0 (J0 === 0); leaving to the menu (ChAz, J0 = 2 -> 1)
  // clamps entity groups > 4 to 0, which turned a live opponent into an ally and triggered a false win.
  if (screen !== null && screen !== 0) {
    return JSON.stringify({ entities: [], hits, hasHits, screen });
  }
  const out = [];
  for (const o of this) {
    if (o.x === 0 && o.z === 0) continue;
    const e = { slot: o.index };
    const d = o.e0;
    if (d) for (const k of identity) e[k] = d[k];
    for (const k of Object.keys(o)) {
      const v = o[k];
      if (v === null || v === undefined) continue;
      const t = typeof v;
      if (t === 'number' || t === 'boolean' || t === 'string') e[k] = v;
    }
    if (Array.isArray(o.P3)) e.P3 = o.P3.slice();
    out.push(e);
  }
  const res = { entities: out, hits, hasHits };
  if (screen !== null) res.screen = screen;
  return JSON.stringify(res);
}`;

export const READ_NEXT = `function (identity, lastSig, timeoutMs) {
  const pool = this;
  const read = ${READ_LIVE};
  const leftFight = () => {
    const game = typeof FouV !== 'undefined' && FouV._ ? FouV._ : null;
    return !!game && typeof game.J0 === 'number' && game.J0 !== 0;
  };
  const sig = () => {
    let s = 0;
    for (const o of pool) {
      if (o.x === 0 && o.z === 0) continue;
      s = (s * 31 + (o.Ts | 0) * 7 + (o.waiting | 0) * 3 + Math.round(o.x * 8) + Math.round(o.y * 8) + Math.round(o.z * 8)) | 0;
    }
    return s;
  };
  return new Promise((resolve) => {
    const t0 = performance.now();
    const step = () => {
      const s = sig();
      const pendingHits = typeof Sh7E !== 'undefined' && Array.isArray(Sh7E._hits) && Sh7E._hits.length > 0;
      if (leftFight() || s !== lastSig || pendingHits || performance.now() - t0 > timeoutMs) {
        resolve('{"sig":' + s + ',"live":' + read.call(pool, identity) + '}');
      } else requestAnimationFrame(step);
    };
    step();
  });
}`;

export const fighters = (live) => live.filter((e) => e.type === 0);
