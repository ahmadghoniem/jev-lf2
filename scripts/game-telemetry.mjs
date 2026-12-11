// Per-game telemetry from saved runs, with the same code the game loop runs live
// (src/telemetry/summary.mjs): average MP when a picked special actually started, average
// answer time per ask and total model time, ask and special-start counts.
// Usage: node scripts/game-telemetry.mjs <runDir>...
import { summarizeRunDir } from '../src/telemetry/summary.mjs';

const dirs = process.argv.slice(2);
if (!dirs.length) { console.error('usage: node scripts/game-telemetry.mjs <runDir>...'); process.exit(1); }
for (const dir of dirs) console.log(`${dir} ${JSON.stringify(summarizeRunDir(dir))}`);
