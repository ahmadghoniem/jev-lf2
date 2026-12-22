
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
  if (className === 'Sh7E') await cdp.send('Runtime.callFunctionOn', {
    objectId: proto.objectId, returnByValue: true, functionDeclaration: installLogging.toString(),
  });
  return proto.objectId;
}

export function installLogging() {
  if (typeof Sh7E === 'undefined' || typeof LWAh === 'undefined' || typeof VuC1 !== 'function' || typeof IgUc !== 'function') return false;
  const installHealth = (state) => {
    if (state.b3HealthInstalled) return true;
    state.b3HealthInstalled = true;
    state.healthRound = state.firstEngineTick;
    const inFight = () => typeof FouV !== 'undefined' && FouV._?.J0 === 0;
    state.hiddenSinceRead = typeof document !== 'undefined' && inFight() && document.hidden;
    state.unfocusedSinceRead = typeof document !== 'undefined' && inFight() && !document.hasFocus();
    if (typeof document !== 'undefined') {
      const mark = (key) => {
        if (!inFight()) return;
        if (state.healthRound !== state.firstEngineTick) {
          state.healthRound = state.firstEngineTick;
          state.hiddenSinceRead = false;
          state.unfocusedSinceRead = false;
        }
        state[key] = true;
      };
      document.addEventListener('visibilitychange', () => { if (document.hidden) mark('hiddenSinceRead'); });
      globalThis.addEventListener?.('blur', () => mark('unfocusedSinceRead'));
    }
    const wrappedHit = IgUc;
    IgUc = function (game, slot) {
      const start = Sh7E._hits?.length ?? 0;
      const victims = state.safe(() => new Map((game.Je[slot]?.V3 ?? []).slice(0, game.Je[slot]?.M3 ?? 0).map((index) => {
        const e = game.Je[index];
        return [index, e?.e0?.type === 0 ? { id: e.e0.id, frame: e.Ts, guard: e.h3 } : null];
      })));
      const result = wrappedHit(game, slot);
      state.safe(() => {
        for (const h of (Sh7E._hits ?? []).slice(start)) {
          if (h.hitter === slot && victims?.get(h.victim)) h.victimBefore = victims.get(h.victim);
        }
      });
      return result;
    };
    return true;
  };
  if (globalThis.__lf2LoggingB2) return installHealth(globalThis.__lf2LoggingB2);
  const spawnAnchor = 'a.Je[o].ls=a.Je[J].ls,h=0';
  const spawnReady = 'a.Je[o].z=Math.floor(a.Je[o].ns),2==y.kind';
  const hitAnchor = 'if(t.Je[i].h3=45,300==t.Je[i].e0.id)';
  const fieldAnchor = 'else if(9==d.kind)3==t.Je[i].e0.type?(';
  const tickSource = VuC1.toString(), hitSource = IgUc.toString();
  if (tickSource.split(spawnAnchor).length !== 2 || tickSource.split(spawnReady).length !== 2 || hitSource.split(hitAnchor).length !== 2 || hitSource.split(fieldAnchor).length !== 2) return false;
  const state = {
    sequence: 0, objects: new WeakMap(), impacts: [], spawns: [], earlyHits: [], inputs: [],
    hitTick: null, hitOwners: new Map(),
    roundTick: null, firstRoundTick: null, firstEngineTick: null, roundStartMs: null, logging: false,
    errors: [],
    safe(fn) {
      try { return fn(); } catch (error) {
        if (this.errors.length < 10) this.errors.push(String(error));
        return null;
      }
    },
    snapshot(e) {
      if (!e || !e.e0 || e.e0.type === 0) return null;
      let object = this.objects.get(e);
      if (!object) {
        object = { objectId: ++this.sequence, spawnTick: null, originalOwner: null, casterId: null, casterFrame: null, originObserved: false };
        this.objects.set(e, object);
      }
      const engineOwner = Number.isInteger(e.ls) && e.ls !== 99 && e.ls >= 0 ? e.ls : null;
      if (object.engineOwner !== engineOwner) { object.engineOwner = engineOwner; object.effectiveOwner = engineOwner; }
      const owner = object.effectiveOwner ?? engineOwner;
      if (e.e0.type === 3 && object.originObserved && object.originalOwner == null && owner != null) object.originalOwner = owner;
      const heldBy = e.dh < 0 && Number.isInteger(e.e3) && e.e3 >= 0 ? e.e3 : null;
      return { ...object, generationId: object.generationId ?? object.objectId, slot: e.index, id: e.e0.id, dataName: e.e0.name, type: e.e0.type, frame: e.Ts, owner, currentOwner: owner,
        reflectedFrom: object.originalOwner != null && (object.deflectedBy != null || object.originalOwner !== owner) ? object.originalOwner : null, engineOwner,
        heldBy, lastHitBy: object.lastHitBy ?? null,
        x: e.x, y: e.y, z: e.z, vx: e.Cs, vy: e.Xs, vz: e.vs, group: e.group, hp: e.qe, weaponHp: e.v3 };
    },
    beforeHit(e) {
      const current = this.snapshot(e);
      if (!current) return null;
      if (this.hitTick !== Sh7E.j0) { this.hitTick = Sh7E.j0; this.hitOwners.clear(); }
      const key = current.generationId;
      if (!this.hitOwners.has(key)) {
        const { owner, currentOwner, engineOwner, effectiveOwner, originalOwner, reflectedFrom, deflectedBy,
          deflectorId, deflectorFrame, deflectorOwner, deflectorObjectId, deflectionTick, lastHitBy } = current;
        this.hitOwners.set(key, { owner, currentOwner, engineOwner, effectiveOwner, originalOwner, reflectedFrom,
          deflectedBy, deflectorId, deflectorFrame, deflectorOwner, deflectorObjectId, deflectionTick, lastHitBy });
      }
      return { ...current, ...this.hitOwners.get(key) };
    },
    spawn(game, slot, parentSlot, action) {
      const e = game.Je[slot], parent = game.Je[parentSlot];
      if (!e?.e0 || e.e0.type === 0 || !parent?.e0) return;
      const child = this.objects.get(e);
      if (!child) return;
      if (parent.e0.type === 0) {
        Object.assign(child, { originalOwner: parent.ls === 99 ? parentSlot : parent.ls, casterId: parent.e0.id, casterSlot: parentSlot, casterFrame: parent.Ts });
      } else {
        const prior = this.snapshot(parent);
        if (prior && parent.e0.f[parent.Ts]?.state === 3003 && parent.e0.id === e.e0.id && [3000, 3005, 3006].includes(e.e0.f[action]?.state)) {
          Object.assign(child, { objectId: prior.objectId, originalOwner: prior.originalOwner, casterId: prior.casterId, casterSlot: prior.casterSlot, casterFrame: prior.casterFrame, spawnTick: prior.spawnTick, continuedFromSlot: parentSlot,
            deflectedBy: prior.deflectedBy, deflectorId: prior.deflectorId, deflectorFrame: prior.deflectorFrame,
            deflectorOwner: prior.deflectorOwner, deflectorObjectId: prior.deflectorObjectId, deflectionTick: prior.deflectionTick, lastHitBy: prior.lastHitBy });
        } else if (prior) {
          Object.assign(child, { originalOwner: prior.originalOwner, casterId: prior.casterId, casterSlot: prior.casterSlot, casterFrame: prior.casterFrame, parentObjectId: prior.objectId });
        }
      }
    },
    spawned(e) {
      if (e?.e0?.type === 0) return;
      const snapshot = this.snapshot(e);
      if (snapshot) this.spawns.push(snapshot);
      const meta = this.objects.get(e);
      if (meta) delete meta.newSpawn;
    },
    impact(game, hitter, victim, d) {
      const a = game.Je[hitter], b = game.Je[victim];
      if (!a?.e0 || !b?.e0 || b.e0.type === 0) return;
      const from = this.beforeHit(a), to = this.beforeHit(b);
      this.impacts.push({ tick: Sh7E.j0, hitter, victim, hitterId: a.e0.id, victimId: b.e0.id,
        frame: a.$u, victimFrame: b.Ts, kind: d.kind, effect: d.effect, injury: d.Yo,
        owner: a.ls, hitterObjectId: from?.objectId ?? null, victimObjectId: to?.objectId ?? null,
        hitterObject: from, victimObject: to });
    },
  };
  const instrumentedHit = hitSource.replace(hitAnchor, 'if(globalThis.__lf2LoggingB2.safe(()=>globalThis.__lf2LoggingB2.impact(t,s,i,d)),t.Je[i].h3=45,300==t.Je[i].e0.id)')
    .replace(fieldAnchor, fieldAnchor + 'globalThis.__lf2LoggingB2.safe(()=>globalThis.__lf2LoggingB2.impact(t,s,i,d)),');
  const instrumentedTick = tickSource.replace(spawnAnchor, 'a.Je[o].ls=a.Je[J].ls,globalThis.__lf2LoggingB2.safe(()=>globalThis.__lf2LoggingB2.spawn(a,o,J,y.action)),h=0')
    .replace(spawnReady, 'a.Je[o].z=Math.floor(a.Je[o].ns),globalThis.__lf2LoggingB2.safe(()=>globalThis.__lf2LoggingB2.spawned(a.Je[o])),2==y.kind');
  let hit, update;
  try {
    hit = (0, eval)('(' + instrumentedHit + ')');
    update = (0, eval)('(' + instrumentedTick + ')');
  } catch { return false; }
  const init = LWAh.prototype.Qe;
  const game = typeof FouV !== 'undefined' ? FouV._ : null;
  if (game?.J0 === 0) {
    state.roundTick = game.Vs;
    state.firstRoundTick = game.Vs;
    state.firstEngineTick = Sh7E.j0;
    state.roundStartMs = game.Vs === 0 ? Date.now() : null;
  }
  globalThis.__lf2LoggingB2 = state;
  LWAh.prototype.Qe = function (...args) {
    const result = init.apply(this, args);
    state.safe(() => {
      if (this.e0?.type !== 0) state.objects.set(this, { objectId: ++state.sequence, generationId: state.sequence, spawnTick: Sh7E.j0,
        originalOwner: null, casterId: null, casterFrame: null, originObserved: true, newSpawn: true });
      else state.objects.delete(this);
    });
    return result;
  };
  IgUc = function (game, slot) {
    const start = Sh7E._hits?.length ?? 0;
    const impactStart = state.impacts.length;
    const hitter = game.Je[slot];
    const object = state.safe(() => state.beforeHit(hitter));
    const cloneParent = hitter?.e0?.type === 0 && Number.isInteger(hitter.parent) && hitter.parent >= 0 ? hitter.parent : null;
    const result = hit(game, slot);
    state.safe(() => {
      for (const impact of state.impacts.slice(impactStart)) {
        const victim = game.Je[impact.victim];
        const meta = state.objects.get(victim);
        if (meta) meta.lastHitBy = slot;
        if (meta && (victim.group !== impact.victimObject?.group || (victim.e0.type === 3 && [30, 40].includes(victim.Ts) && victim.Ts !== impact.victimFrame))) {
          meta.effectiveOwner = impact.hitterObject?.owner ?? (hitter.ls === 99 ? null : hitter.ls);
          meta.engineOwner = victim.ls === 99 ? null : victim.ls;
          if (meta.originalOwner != null && (victim.e0.type === 3 || impact.victimObject?.casterId != null)) {
            const holder = impact.hitterObject?.heldBy;
            const deflector = holder != null ? game.Je[holder] : hitter;
            meta.deflectedBy = holder ?? slot;
            meta.deflectorId = deflector.e0.id;
            meta.deflectorFrame = holder != null ? deflector.$u ?? deflector.Ts : impact.frame;
            meta.deflectorOwner = meta.effectiveOwner;
            meta.deflectorObjectId = holder != null ? null : impact.hitterObjectId;
            meta.deflectionTick = impact.tick;
          }
        }
        impact.victimAfter = state.snapshot(victim);
        impact.hitterAfter = state.snapshot(game.Je[slot]);
      }
      for (const h of (Sh7E._hits ?? []).slice(start)) {
        if (h.hitter !== slot) continue;
        if (object) h.objectTelemetry = object;
        if (cloneParent != null) h.cloneParent = cloneParent;
      }
    });
    return result;
  };
  const readInput = LWAh.prototype.ig;
  if (typeof readInput === 'function') LWAh.prototype.ig = function (...args) {
    const frame = this.Ts;
    const history = this.P3?.slice();
    const result = readInput.apply(this, args);
    state.safe(() => { if (this.e0?.type === 0 && this.Ts !== frame) state.inputs.push({ tick: Sh7E.j0, slot: this.index,
      id: this.e0.id, from: frame, to: this.Ts, history, keyHistory: this.P3?.slice() }); });
    return result;
  };
  VuC1 = function (game) {
    state.safe(() => {
      if (state.roundTick == null || game.Vs < state.roundTick) {
        state.firstRoundTick = game.Vs;
        state.firstEngineTick = Sh7E.j0;
        state.roundStartMs = game.Vs === 0 ? Date.now() : null;
        state.logging = false;
        state.earlyHits = [];
        state.impacts = [];
        state.spawns = [];
        state.inputs = [];
      }
      state.roundTick = game.Vs;
    });
    const result = update(game);
    state.safe(() => {
      for (let i = 0; i < game.xs; i++) {
        const e = game.Je[i];
        if (!game.We[i] || !e?.e0 || e.e0.type === 0) continue;
        const object = state.objects.get(e);
        if (object?.newSpawn || !object) {
          state.spawned(e);
        }
      }
    });
    return result;
  };
  return installHealth(state);
}

export async function openEntityPool(cdp, className = CLASSES.entity) {
  const prototypeObjectId = await classPrototype(cdp, className);
  const q = await cdp.send('Runtime.queryObjects', { prototypeObjectId });
  const poolId = q.result?.objects?.objectId;
  if (!poolId) throw new Error(`queryObjects returned nothing for ${className}`);

  await cdp.send('Runtime.callFunctionOn', { objectId: poolId, returnByValue: true, functionDeclaration: installLogging.toString() });

  const unpack = (raw) => {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (Array.isArray(parsed)) return parsed;
    const list = parsed?.entities ?? [];
    if (Array.isArray(parsed?.hits)) Object.defineProperty(list, 'hits', { value: parsed.hits, enumerable: false });
    if (parsed?.hasHits) Object.defineProperty(list, 'hasHits', { value: true, enumerable: false });
    if (parsed?.observation) Object.defineProperty(list, 'observation', { value: parsed.observation, enumerable: false });
    if (parsed?.screen != null) Object.defineProperty(list, 'screen', { value: parsed.screen, enumerable: false });
    return list;
  };

  const read = async (logging = false) => {
    const r = await cdp.send('Runtime.callFunctionOn', {
      objectId: poolId,
      returnByValue: true,
      functionDeclaration: READ_LIVE,
      arguments: [{ value: IDENTITY }, { value: logging }],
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

export const READ_LIVE = `function (identity, logging = false) {
  const game = typeof FouV !== 'undefined' && FouV._ ? FouV._ : null;
  const screen = game && typeof game.J0 === 'number' ? game.J0 : null;
  const hasHits = typeof Sh7E !== 'undefined' && Array.isArray(Sh7E._hits);
  const hits = hasHits && Sh7E._hits.length ? Sh7E._hits.splice(0, Sh7E._hits.length) : [];
  const telemetry = globalThis.__lf2LoggingB2;
  const left = game?.eo?.[0];
  const width = typeof GLOBAL_ZOOM_WIDTH === 'number' ? GLOBAL_ZOOM_WIDTH : null;
  const observation = {
    engineTick: typeof Sh7E !== 'undefined' ? Sh7E.j0 ?? null : null,
    roundTick: game?.Vs ?? null, observedAtMs: Date.now(), afterMatch: game?._a ?? null,
    camera: Number.isFinite(left) && Number.isFinite(width) ? { left, right: left + width } : null,
    windowHidden: typeof document !== 'undefined' ? document.hidden : null,
    windowFocused: typeof document !== 'undefined' ? document.hasFocus() : null,
    pageWasHidden: telemetry?.healthRound === telemetry?.firstEngineTick ? telemetry?.hiddenSinceRead ?? null : false,
    pageWasUnfocused: telemetry?.healthRound === telemetry?.firstEngineTick ? telemetry?.unfocusedSinceRead ?? null : false,
    instrumentation: !!telemetry, instrumentationErrors: telemetry?.errors?.slice() ?? [],
  };
  if (telemetry && screen === 0) {
    if (!telemetry.logging && !logging) telemetry.earlyHits.push(...hits);
    if (logging) {
      telemetry.healthRound = telemetry.firstEngineTick;
      telemetry.hiddenSinceRead = false;
      telemetry.unfocusedSinceRead = false;
      observation.objectHits = telemetry.impacts.splice(0);
      observation.spawns = telemetry.spawns.splice(0);
      observation.inputTransitions = telemetry.inputs.splice(0);
      if (!telemetry.logging) {
        const start = telemetry.firstRoundTick === 0 ? telemetry.firstEngineTick : Number.isFinite(observation.engineTick) && Number.isFinite(observation.roundTick) ? observation.engineTick - observation.roundTick : null;
        observation.preStart = { firstObservedRoundTick: telemetry.firstRoundTick ?? observation.roundTick,
          firstEngineTick: telemetry.firstEngineTick, roundStartMs: telemetry.roundStartMs, complete: telemetry.firstRoundTick === 0 && hasHits && !telemetry.errors.length,
          hits: [...telemetry.earlyHits, ...hits].filter(h => start == null || h.tick >= start),
          objects: observation.spawns, objectHits: observation.objectHits, inputTransitions: observation.inputTransitions };
        telemetry.earlyHits = [];
        telemetry.logging = true;
      }
    }
  }
  // px.js runs the fight loop only on screen 0 (J0 === 0); leaving to the menu (ChAz, J0 = 2 -> 1)
  // clamps entity groups > 4 to 0, which turned a live opponent into an ally and triggered a false win.
  if (screen !== null && screen !== 0) {
    return JSON.stringify({ entities: [], hits, hasHits, screen, observation });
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
    if (game?.We) e.logActive = !!game.We[o.index];
    if (telemetry && e.logActive && o.e0?.type !== 0) e.objectTelemetry = telemetry.safe(() => telemetry.snapshot(o));
    if (Array.isArray(o.P3)) e.P3 = o.P3.slice();
    out.push(e);
  }
  const res = { entities: out, hits, hasHits, observation };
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
        resolve('{"sig":' + s + ',"live":' + read.call(pool, identity, true) + '}');
      } else requestAnimationFrame(step);
    };
    step();
  });
}`;

export const fighters = (live) => live.filter((e) => e.type === 0);
