import { checkSpec } from '../src/paired.mjs';

// Kept out of src/ so the renderer pin (git tree of src/) of a series in progress does not move.
const PINS = ['sha256', 'bf16', 'compile'];

export function sameSeries(a, b) {
  const pick = ({ arms, fixtures, reps, seconds, difficulty, copy, renderer }) => JSON.stringify({ arms: arms.map(({ name, model }) => ({ name, model })), fixtures, reps, seconds, difficulty, copy, renderer });
  if (pick(a) !== pick(b)) return false;
  return a.arms.every((x, i) => PINS.every((k) => x[k] == null || b.arms[i][k] == null || x[k] === b.arms[i][k]));
}

export function mergePins(pinned, spec) {
  return { ...pinned, arms: pinned.arms.map((x, i) => (x.sha256 ? x : { ...x, ...Object.fromEntries(PINS.map((k) => [k, spec.arms[i][k]])) })) };
}

export function checkStarted(spec) {
  const served = spec.arms.filter((a) => a.sha256);
  const why = served.length ? [] : ['no arm served yet'];
  if (served.some((a) => !(a.bf16 && a.compile))) why.push('an arm is not served with bf16 and compile');
  return [...why, ...checkSpec({ ...spec, arms: spec.arms.map((a) => (a.sha256 ? a : { ...a, sha256: 'later', bf16: true, compile: true })) })];
}
