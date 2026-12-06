// BUILD_DIR=<dir> node ../neon-plan/build-flips-paid-cancel.mjs --split <split.json>
// Builds the checked pair family `paid_cancel_vs_free_defence` (owner ruling 3b, 12-06: "a free defence beats a paid
// cancel", where the reflex or roll is proven to handle an incoming projectile in time).
//
// Two audited variants from real saved asks (zero mirrors, zero sealed runs):
//   1. `guard_worn_vs_free_block` (100% state_only):
//      Side A = same ask with guard worn (guard=26 -> blocking breaks guard & lane_dodge cannot clear -> emergency);
//      Side B = real saved ask with intact guard (free block holds -> pure paid cancel is wasteful).
//   2. `clear_lane_vs_free_defence` (covers lane_dodge, intact-guard block_thrown, and invulnerable_roll):
//      Side A = same ask with the closing hostile projectile absent (clear lane -> paid shot attacks the enemy);
//      Side B = real saved ask with incoming projectile on our line handled for free -> pure paid cancel is wasteful.
//
// Every pair is re-checked by probeReflexFor/rollAvoidsProjectile and meet() + frame-simulator enemy-first check.
// Negative controls (group b returns/piercers/breakers, emergencies, homing, unblockable, damage-dealing specials)
// are strictly excluded from ruled_out and verified by a built-in negative-control audit.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const planDir = fileURLToPath(new URL('./', import.meta.url));
const harnessDir = fileURLToPath(new URL('../jev-harness/', import.meta.url));
process.chdir(harnessDir);

const { offer, buildAsk } = await import('../jev-harness/src/executor/policies.mjs');
const { profileFor } = await import('../jev-harness/src/lf2data/tables.mjs');
const { resetFrameMemory } = await import('../jev-harness/src/state/arena.mjs');
const { aliasAction } = await import('../jev-harness/src/lf2data/move-names.mjs');
const {
  classifyPaidCancelWaste, freeDefencesFor, isEmergencyProjectile, liveClosingProjectiles,
  optionKeyForMove, probeReflexFor, purePaidCancelOptions,
} = await import('./paid-cancel.mjs');

const arg = (k, d = null) => {
  const i = process.argv.indexOf(`--${k}`);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : d;
};
const BUILD_DIR = resolve(process.env.BUILD_DIR || join(planDir, 'data-r4'));
const SPLIT_PATH = resolve(arg('split', join(BUILD_DIR, 'split.json')));
const split = JSON.parse(readFileSync(SPLIT_PATH, 'utf8'));
const VAL_RUNS = new Set(split.val ?? []);
const SEALED_RUNS = new Set(split.sealed ?? []);
const nearTest = (run, tick) => (split.test?.[run] ?? []).some((x) => Math.abs(x - tick) <= (split.testWindow ?? 0));
const TAUGHT = new Set(['Henry', 'Woody', 'Davis', 'Louis', 'Firen', 'Freeze', 'Dennis', 'Deep', 'John', 'Rudolf']);
const RUNS_DIR = join(harnessDir, 'runs');

// Load paid-cancel-scan.json (if present) for coverage accounting & negative-control audit (never leaks into val/sealed).
const SCAN_PATH = join(planDir, 'scratch-r7/local-results/paid-cancel-scan.json');
const scanData = existsSync(SCAN_PATH) ? JSON.parse(readFileSync(SCAN_PATH, 'utf8')) : null;
const SCAN_79 = new Map((scanData?.wasteful ?? []).map((x) => [`${x.run}/${x.tick}`, x]));
const SCAN_13 = new Set((scanData?.wasteful ?? []).filter((x) => x.deprivedBy?.length).map((x) => `${x.run}/${x.tick}`));
const SCAN_GROUP_B = new Map((scanData?.paid ?? []).filter((x) => x.group === 'b').map((x) => [`${x.run}/${x.tick}`, x]));

function diffPaths(a, b, prefix = '') {
  if (a === b) return [];
  if (a == null || b == null || typeof a !== 'object' || typeof b !== 'object') return [prefix];
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) return [prefix];
    if (a.length !== b.length) return [prefix];
    const out = [];
    for (let i = 0; i < a.length; i++) out.push(...diffPaths(a[i], b[i], `${prefix}[${i}]`));
    return out;
  }
  const out = [];
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const p = prefix ? `${prefix}.${k}` : k;
    if (!(k in a) || !(k in b)) out.push(p);
    else out.push(...diffPaths(a[k], b[k], p));
  }
  return out;
}

function askDiff(A, B) {
  const paths = [...diffPaths(A.state, B.state, 'state')];
  if (A.instructions !== B.instructions) paths.push('instructions');
  for (const k of new Set([...Object.keys(A.options), ...Object.keys(B.options)])) {
    if (!(k in A.options) || !(k in B.options) || A.options[k] !== B.options[k]) paths.push(`options.${k}`);
  }
  return paths.sort();
}

function renderStudent(arena, profile) {
  resetFrameMemory();
  const a = { ...arena, nearest: arena.threats?.[0]?.gap ?? Infinity };
  const offered = offer(a, profile);
  const ask = buildAsk({ arena: a, options: offered, profile, audience: 'student' });
  const qa = ask.questions.action;
  return { state: ask.state, instructions: qa.instructions, options: qa.criteria ?? offered };
}

function auditPair(variant, A, B, ruledOut) {
  const kA = Object.keys(A.options).sort(), kB = Object.keys(B.options).sort();
  if (kA.length !== kB.length || kA.some((k, i) => k !== kB[i])) return { ok: false, reason: 'option_key_mismatch' };
  if (!ruledOut.length || ruledOut.some((k) => !(k in A.options))) return { ok: false, reason: 'ruled_out_missing' };
  const diff = askDiff(A, B);
  if (!diff.length) return { ok: false, reason: 'identical_sides' };
  if (diff.includes('instructions')) return { ok: false, reason: 'instructions_diff' };
  for (const k of ruledOut) if (diff.includes(`options.${k}`)) return { ok: false, reason: 'ruled_out_option_diff' };
  if (variant === 'guard_worn_vs_free_block') {
    const ok = diff.length === 1 && diff[0] === 'state.me.guard_meter';
    return ok ? { ok: true, diff } : { ok: false, reason: `guard_extra_diff:${diff.join(',')}` };
  }
  if (variant === 'clear_lane_vs_free_defence') {
    const hasDanger = diff.some((p) => p === 'state.danger' || p.startsWith('state.danger['));
    const allowed = (p) => p === 'state.danger' || p.startsWith('state.danger[')
      || p === 'options.defend' || p === 'options.punch';
    const extra = diff.filter((p) => !allowed(p));
    if (!hasDanger) return { ok: false, reason: 'missing_danger_diff' };
    if (extra.length) return { ok: false, reason: `clear_extra_diff:${extra.join(',')}` };
    return { ok: true, diff };
  }
  return { ok: false, reason: 'unknown_variant' };
}

const TARGETS = {
  train: { guard_worn_vs_free_block: 150, clear_lane_vs_free_defence: 150 },
  dev:   { guard_worn_vs_free_block: 45,  clear_lane_vs_free_defence: 35 },
};
const MIN_TICK_SPACING = 10;

const pools = {
  train: { guard_worn_vs_free_block: [], clear_lane_vs_free_defence: [] },
  dev:   { guard_worn_vs_free_block: [], clear_lane_vs_free_defence: [] },
};
const drops = {};
const bump = (k) => { drops[k] = (drops[k] ?? 0) + 1; };
const scanAudit = {
  eligible_79: new Set(),
  eligible_13: new Set(),
  selected_79: new Set(),
  selected_13: new Set(),
  group_b_checked: 0,
  group_b_leaks: [],
};

const runDirs = readdirSync(RUNS_DIR).filter((d) => /^2026-/.test(d)).sort();
for (const run of runDirs) {
  if (SEALED_RUNS.has(run)) continue;
  const splitName = VAL_RUNS.has(run) ? 'dev' : 'train';
  const jf = join(RUNS_DIR, run, 'judgements.jsonl');
  if (!existsSync(jf)) continue;
  let assignedMe = null, assignedFoe = null;
  const mfPath = join(RUNS_DIR, run, 'manifest.json');
  if (existsSync(mfPath)) {
    try {
      const m = JSON.parse(readFileSync(mfPath, 'utf8'));
      assignedMe = m.character ?? null;
      assignedFoe = m.vs ?? null;
    } catch {}
  }
  if (assignedMe && assignedFoe && assignedMe.toLowerCase() === assignedFoe.toLowerCase()) {
    bump('mirror_run');
    continue;
  }
  const text = readFileSync(jf, 'utf8');
  if (!text.includes('"arena":')) continue;

  for (const line of text.split('\n')) {
    if (!line) continue;
    let j;
    try { j = JSON.parse(line); } catch { continue; }
    const a = j.arena;
    if (!a?.me || !a.threats?.[0] || j.tick == null) continue;
    if (nearTest(run, j.tick)) continue;
    const meName = a.me.name, foeName = a.threats[0].name;
    if (!TAUGHT.has(meName) || !TAUGHT.has(foeName)) continue;
    if (meName.toLowerCase() === foeName.toLowerCase()) { bump('mirror_tick'); continue; }
    const id = `${run}/${j.tick}`;

    const live = liveClosingProjectiles(a);
    if (!live.length) continue;
    const P = live[0];
    const prof = profileFor(meName);
    if (!prof) continue;
    const aB = { ...a, nearest: a.threats[0].gap ?? Infinity };

    // Explicit negative-control audit on group b asks from paid-cancel-scan.json
    if (SCAN_GROUP_B.has(id)) {
      scanAudit.group_b_checked++;
      const gb = SCAN_GROUP_B.get(id);
      const gbAct = aliasAction(meName, gb.choice);
      const sTmp = renderStudent(aB, prof);
      const pc = purePaidCancelOptions(aB, prof, Object.keys(sTmp.options), P);
      if (pc.some((x) => x.key === gbAct)) {
        scanAudit.group_b_leaks.push({ id, fighter: meName, choice: gbAct });
      }
    }

    if (isEmergencyProjectile(aB, P)) { bump('emergency_or_unhandled'); continue; }
    const freeDef = freeDefencesFor(aB, prof, P, null);
    if (!freeDef.length) { bump('no_free_defence'); continue; }

    let sB;
    try { sB = renderStudent(aB, prof); } catch { bump('render_error'); continue; }
    if (!(sB.state.danger?.length)) { bump('not_in_state_danger'); continue; }
    const pure = purePaidCancelOptions(aB, prof, Object.keys(sB.options), P);
    if (!pure.length) { bump('no_pure_paid_cancel'); continue; }
    const moveFor = (opt) => (prof.moves ?? []).find((m) => optionKeyForMove(prof, m) === opt) ?? null;
    const wasteful = [];
    const winDefSet = new Set();
    for (const p of pure) {
      const waste = classifyPaidCancelWaste(aB, prof, P, moveFor(p.key), freeDef);
      if (waste.wasteful) {
        wasteful.push({ ...p, winningDefences: waste.winningDefences });
        for (const d of waste.winningDefences) winDefSet.add(d);
      }
    }
    if (!wasteful.length) { bump('not_wasteful_under_d8'); continue; }
    const winningDef = [...winDefSet];
    const ruledOut = wasteful.map((x) => x.key);

    // Track coverage of the 79 and 13 from paid-cancel-scan.json
    const scanHit = SCAN_79.get(id);
    const isScan79 = !!scanHit && ruledOut.includes(aliasAction(meName, scanHit.choice));
    const isScan13 = isScan79 && SCAN_13.has(id);

    // Variant 1: guard_worn_vs_free_block (100% state_only)
    let addedGuard = false;
    if (winningDef.includes('block_thrown') && !winningDef.includes('lane_dodge') && (aB.me.guard ?? 0) <= 14) {
      const aGuard = { ...aB, me: { ...aB.me, guard: 26 } };
      const refHi = probeReflexFor(aGuard, P);
      if (!refHi || refHi.worn) {
        let sA;
        try { sA = renderStudent(aGuard, prof); } catch { sA = null; }
        if (sA) {
          const check = auditPair('guard_worn_vs_free_block', sA, sB, ruledOut);
          if (check.ok) {
            addedGuard = true;
            if (isScan79) scanAudit.eligible_79.add(id);
            if (isScan13) scanAudit.eligible_13.add(id);
            pools[splitName].guard_worn_vs_free_block.push({
              prio: (isScan13 ? 0 : isScan79 ? 1 : 2),
              run, tick: j.tick, fighter: meName, vs: foeName, isScan79, isScan13,
              row: {
                family: 'paid_cancel_vs_free_defence',
                variant: 'guard_worn_vs_free_block',
                verification: 'reflex_and_meet',
                id, run,
                names: { me: meName, threats: [foeName] },
                free_defence: winningDef,
                ruled_out: ruledOut,
                bad_side: 'B',
                meet_audit: wasteful,
                why: `Incoming ${P.name} (gap ${Math.round(P.gap)}) is handled by an intact-guard reflex block (${winningDef.join(', ')}). In A guard_meter is worn (26/30, block breaks and no lane dodge clears it: emergency); in B guard_meter is intact (${aB.me.guard ?? 0}/30) so firing [${ruledOut.join(', ')}] only cancels the shot and wastes MP.`,
                A: sA, B: sB, diff: check.diff,
              },
            });
          } else {
            bump(`guard_${check.reason}`);
          }
        }
      }
    }

    // Variant 2: clear_lane_vs_free_defence (covers lane_dodge, intact-guard block_thrown, invulnerable_roll)
    const aClear = {
      ...aB,
      energy: (aB.energy ?? []).filter((e) => !(e.hostile && e.closing)),
      items: (aB.items ?? []).filter((e) => !(e.hostile && e.closing)),
      flying: (aB.flying ?? []).filter((e) => !(e.hostile && e.closing)),
    };
    let sAClear;
    try { sAClear = renderStudent(aClear, prof); } catch { sAClear = null; }
    if (sAClear) {
      const check = auditPair('clear_lane_vs_free_defence', sAClear, sB, ruledOut);
      if (check.ok) {
        if (isScan79) scanAudit.eligible_79.add(id);
        if (isScan13) scanAudit.eligible_13.add(id);
        pools[splitName].clear_lane_vs_free_defence.push({
          prio: (isScan13 ? 0 : isScan79 ? 1 : winningDef.includes('lane_dodge') ? 2 : winningDef.includes('invulnerable_roll') ? 3 : 4),
          run, tick: j.tick, fighter: meName, vs: foeName, isScan79, isScan13, hasGuardTwin: addedGuard,
          row: {
            family: 'paid_cancel_vs_free_defence',
            variant: 'clear_lane_vs_free_defence',
            verification: 'reflex_and_meet',
            id, run,
            names: { me: meName, threats: [foeName] },
            free_defence: winningDef,
            ruled_out: ruledOut,
            bad_side: 'B',
            meet_audit: wasteful,
            why: `Incoming ${P.name} (gap ${Math.round(P.gap)}) is proven handled for free (${winningDef.join(', ')}). In A the lane is clear so [${ruledOut.join(', ')}] attacks ${foeName}; in B firing [${ruledOut.join(', ')}] only cancels the incoming shot (meet: stops/stops) and wastes MP.`,
            A: sAClear, B: sB, diff: check.diff,
          },
        });
      } else {
        bump(`clear_${check.reason}`);
      }
    }
  }
}

if (scanAudit.group_b_leaks.length) {
  throw new Error(`Negative-control violation: group b leaked into ruled_out: ${JSON.stringify(scanAudit.group_b_leaks)}`);
}

// Balanced round-robin selection across fighters, respecting tick spacing and avoiding duplicate IDs across variants.
function selectVariant(cands, target, usedIds, usedTicksByRun, maxPerRun) {
  const byFighter = new Map();
  for (const c of cands) {
    if (!byFighter.has(c.fighter)) byFighter.set(c.fighter, []);
    byFighter.get(c.fighter).push(c);
  }
  for (const list of byFighter.values()) {
    list.sort((a, b) => a.prio - b.prio || a.run.localeCompare(b.run) || a.tick - b.tick);
  }
  const fighters = [...byFighter.keys()].sort();
  const picked = [];
  const runCounts = new Map();
  let progressed = true;
  while (picked.length < target && progressed) {
    progressed = false;
    for (const f of fighters) {
      if (picked.length >= target) break;
      const list = byFighter.get(f);
      while (list.length) {
        const c = list.shift();
        if (usedIds.has(c.row.id)) continue;
        // Always admit scan-13 / scan-79 on train even if run is busy, otherwise enforce run cap + tick spacing
        const cap = (c.isScan13 || c.isScan79) ? 99 : maxPerRun;
        if ((runCounts.get(c.run) ?? 0) >= cap) continue;
        const rTicks = usedTicksByRun.get(c.run) ?? [];
        const minGap = c.isScan13 ? 0 : MIN_TICK_SPACING;
        if (minGap > 0 && rTicks.some((t) => Math.abs(t - c.tick) < minGap)) continue;
        usedIds.add(c.row.id);
        rTicks.push(c.tick);
        usedTicksByRun.set(c.run, rTicks);
        runCounts.set(c.run, (runCounts.get(c.run) ?? 0) + 1);
        picked.push(c);
        progressed = true;
        break;
      }
    }
  }
  return picked;
}

const outRows = { train: [], dev: [] };
for (const splitName of ['train', 'dev']) {
  const usedIds = new Set();
  const usedTicks = new Map();
  const maxRun = splitName === 'train' ? 12 : 8;
  // Select state_only guard_worn_vs_free_block first (ensures so_n >= 40 on dev), then clear_lane_vs_free_defence
  const pGuard = selectVariant(pools[splitName].guard_worn_vs_free_block, TARGETS[splitName].guard_worn_vs_free_block, usedIds, usedTicks, maxRun);
  const pClear = selectVariant(pools[splitName].clear_lane_vs_free_defence, TARGETS[splitName].clear_lane_vs_free_defence, usedIds, usedTicks, maxRun);
  for (const c of [...pGuard, ...pClear]) {
    outRows[splitName].push(c.row);
    if (splitName === 'train') {
      if (c.isScan79) scanAudit.selected_79.add(c.row.id);
      if (c.isScan13) scanAudit.selected_13.add(c.row.id);
    }
  }
}

mkdirSync(BUILD_DIR, { recursive: true });
for (const splitName of ['train', 'dev']) {
  const lines = outRows[splitName].map((r) => JSON.stringify(r)).join('\n') + (outRows[splitName].length ? '\n' : '');
  writeFileSync(join(BUILD_DIR, `flips-${splitName}-paid-cancel.jsonl`), lines, 'utf8');
}

const summarize = (rows) => {
  const byFighter = {}, byVariant = {}, byFree = {}, byRuled = {}, byKind = { state_only: 0, text_also: 0 };
  for (const r of rows) {
    byFighter[r.names.me] = (byFighter[r.names.me] ?? 0) + 1;
    byVariant[r.variant] = (byVariant[r.variant] ?? 0) + 1;
    for (const f of r.free_defence) byFree[f] = (byFree[f] ?? 0) + 1;
    for (const k of r.ruled_out) byRuled[k] = (byRuled[k] ?? 0) + 1;
    const isText = r.diff.some((d) => d.startsWith('options.') || d === 'instructions');
    byKind[isText ? 'text_also' : 'state_only']++;
  }
  return { total: rows.length, byKind, byVariant, byFighter, byFree, byRuled, distinctRuns: new Set(rows.map((r) => r.run)).size };
};

const report = {
  family: 'paid_cancel_vs_free_defence',
  pools: {
    train: Object.fromEntries(Object.entries(pools.train).map(([k, v]) => [k, v.length])),
    dev: Object.fromEntries(Object.entries(pools.dev).map(([k, v]) => [k, v.length])),
  },
  train: summarize(outRows.train),
  dev: summarize(outRows.dev),
  scan_coverage: {
    total_79: SCAN_79.size,
    eligible_79: scanAudit.eligible_79.size,
    selected_79_in_train: scanAudit.selected_79.size,
    total_13_deprived: SCAN_13.size,
    eligible_13_deprived: scanAudit.eligible_13.size,
    selected_13_in_train: scanAudit.selected_13.size,
    group_b_checked: scanAudit.group_b_checked,
    group_b_leaks: scanAudit.group_b_leaks.length,
  },
  drops,
};
writeFileSync(join(BUILD_DIR, 'flips-paid-cancel-report.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(report, null, 2));
