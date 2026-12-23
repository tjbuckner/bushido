// Write a starter .blend for hand-editing a character: npm run blend -- musashi-0 [--force]
// -> art/blender/custom/<model>.blend. Parts you put in its "custom" collection replace the builder's
// on the next `npm run models` (workflow: art/blender/custom.py). Set BLENDER to override the path.
import { spawnSync } from 'node:child_process';

const blender = process.env.BLENDER ?? 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe';
const args = process.argv.slice(2);
if (!args.some((a) => !a.startsWith('--'))) { console.log('usage: npm run blend -- <model> [--force]   e.g. musashi-0'); process.exit(1); }
const r = spawnSync(blender, ['--background', '--factory-startup', '--python', 'art/blender/starter.py', '--', ...args], { encoding: 'utf8' });
for (const line of `${r.stdout ?? ''}${r.stderr ?? ''}`.split('\n')) if (/STARTER|Error|Traceback|line \d+/.test(line)) console.log(line.trim());
process.exitCode = r.status ?? 1;
