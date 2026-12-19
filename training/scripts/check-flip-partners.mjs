// check-flip-partners.mjs — regression test for the flip builders' partner ownership and rotation
// (owner 12-12 partner brief: "Rotate unused real partners ... Try next matching candidate on failed
// render/audit, avoid reserving rejected or discarded rows, claim both complete boards").
//
// Offline, no game and no builder pass. It checks:
//   1. the shared ledger/rotation helpers (unused partners first, the reuse cap, claim-on-keep, the
//      explicit complete-board reference shape the selector worker reads);
//   2. that every owned builder emits `boards.A`/`boards.B` for each kept pair and rotates real
//      partners rather than keying a donor on object identity;
//   3. that the edge family is paired before thrown_fall, so the sparse edge flip wins a moment the
//      two families both offer.
//
// Run: node training/scripts/check-flip-partners.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('../../', import.meta.url)).split(String.fromCharCode(92)).join('/').replace(/[/]$/, '');
const T = (p) => readFileSync(`${REPO}/training/${p}`, 'utf8');
const { createUseLedger, rotatePartners, momentKey, boardRefs } = await import('../flip-partners.mjs');

let fails = 0;
const check = (name, ok, detail = '') => {
  if (!ok) fails++;
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (detail ? `  (${detail})` : ''));
};

// ---- 1. ledger + rotation ----
{
  const L = createUseLedger(3);
  const cands = [{ run: 'a', tick: 1 }, { run: 'a', tick: 2 }, { run: 'b', tick: 9 }];
  check('rotatePartners keeps the caller order while every partner is unused',
    rotatePartners(cands, L).map(momentKey).join(',') === 'a/1,a/2,b/9');

  L.claim('a/1');
  L.claim('a/1');
  const afterTwo = rotatePartners(cands, L).map(momentKey);
  check('rotatePartners lifts an unused partner ahead of a used one (least-used first)',
    afterTwo[0] === 'a/2' && afterTwo[afterTwo.length - 1] === 'a/1', afterTwo.join(','));

  L.claim('a/1');
  check('the reuse cap drops a fully used partner', !L.canUse('a/1') && rotatePartners(cands, L).map(momentKey).join(',') === 'a/2,b/9');
  check('claim/used/claimed count real partner moments', L.used('a/1') === 3 && L.claimed() === 1);

  // Failed attempts do not spend a partner: the loop only claims after a pair is kept.
  const L2 = createUseLedger(3);
  const tried = rotatePartners(cands, L2);
  check('a partner that is only tried (never claimed) stays free',
    tried.length === 3 && L2.used(momentKey(tried[0])) === 0 && L2.claimed() === 0);
}

check('boardRefs names both complete boards with run and tick',
  JSON.stringify(boardRefs({ run: 'r1', tick: 5 }, { run: 'r2', tick: 9 }))
    === '{"A":{"run":"r1","tick":5},"B":{"run":"r2","tick":9}}');

// ---- 2. every owned builder emits both board references and rotates real partners ----
// A builder carries complete boards either through the shared boardRefs() helper or an explicit
// `boards: { A: { run, tick }, B: { run, tick } }` object on the pair row.
const builders = {
  'build-flips-reach.mjs': /boards: boardRefs\(A, B\)/,
  'build-flips-falls.mjs': /boards: boardRefs\(donor, \{ run: info\.run, tick: moment\.tick \}\)/,
  'build-flips-edge.mjs': /boards: boardRefs\(a\.receipt, b\.receipt\)/,
  'build-flips.mjs': /boards: boardRefs\(\{ run: info\.run, tick: donor\.tick \}/,
  // 12-19 (L7 landing families and the L15b loop-stop pair): both carry explicit boards and rotate real partners.
  'build-flips-landing.mjs': /boards: boardRefs\(F, W\)/,
  'build-flips-loop-stop.mjs': /boards: boardRefs\(W, F\)/,
};
for (const [file, re] of Object.entries(builders)) {
  const src = T(file);
  check(`${file} carries explicit boards A/B on its kept pair rows`, re.test(src));
  check(`${file} imports the shared board reference helper`, /from '\.\/flip-partners\.mjs'/.test(src) && /boardRefs/.test(src));
  check(`${file} references the donor moment (run/tick), not a donor object identity`,
    !/donors\.has\(a\)/.test(src) && !/donorUses\.get\(a\)/.test(src));
}
{
  const falls = T('build-flips-falls.mjs');
  check('build-flips-falls keys the donor ledger on the moment, not the object',
    /donorLedger\.claim\(momentKey\(/.test(falls) && !/donorUses\.set\(pick/.test(falls));
  const edge = T('build-flips-edge.mjs');
  check('build-flips-edge reserves a mid-board donor only after a pair is kept',
    /used\.add\(`\$\{a\.receipt\.run\}\/\$\{a\.receipt\.tick\}`\)/.test(edge));
}
{
  const landing = T('build-flips-landing.mjs');
  check('build-flips-landing rotates the working board through the shared ledger',
    /createUseLedger\(1\)/.test(landing) && /rotatePartners\(\[\.\.\.works\], ledger\)/.test(landing)
    && /ledger\.claim\(momentKey\(W\)\)/.test(landing) && /ledger\.claim\(momentKey\(F\)\)/.test(landing));
  const loop = T('build-flips-loop-stop.mjs');
  check('build-flips-loop-stop rotates the working board through the shared ledger',
    /createUseLedger\(1\)/.test(loop) && /ledger\.claim\(momentKey\(W\)\)/.test(loop)
    && /ledger\.claim\(momentKey\(F\)\)/.test(loop));
}
{
  const reach = T('build-flips-reach.mjs');
  check('build-flips-reach rotates the working near moment without capping candidates before balancing',
    /usedId.has\(partner\)/.test(reach) && /rotatePartners\(near, aLedger\)/.test(reach)
    && /aLedger\.claim\(momentKey\(kept\.A\)\)/.test(reach));
  check('build-flips-reach keeps every far board\'s ordered A candidates for a failed render/audit',
    /pools\[splitName\]\.push\(\{ near: cands, B, key, move, fighter \}\)/.test(reach));
}

// ---- 3. the edge family is paired before thrown_fall (sparse flip wins a contested moment) ----
{
  const falls = T('build-flips-falls.mjs');
  const edgeCall = falls.indexOf("pairFlipFamily(split, 'flip_up_edge'");
  const thrownCall = falls.indexOf("pairFlipFamily(split, 'thrown_fall'");
  check('flip_up_edge is paired before thrown_fall so a contested real moment goes to the edge flip',
    edgeCall >= 0 && thrownCall >= 0 && edgeCall < thrownCall, `edge@${edgeCall} thrown@${thrownCall}`);
}

console.log(fails ? `\n${fails} failed` : '\nall ok');
process.exit(fails ? 1 : 0);
