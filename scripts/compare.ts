// Compare a built model against a target turnaround, view by view:
//   npm run compare [-- musashi-0 reference/musashi/ps1-duelist]
// Writes logs/compare/<model>.png: [target | ours] for front, side and back.
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const blender = process.env.BLENDER ?? 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe';
const [model = 'musashi-0', ref = 'reference/musashi/ps1-duelist'] = process.argv.slice(2);
mkdirSync('logs/compare', { recursive: true });
const out = `logs/compare/${model}.png`;
const r = spawnSync(blender, ['--background', '--factory-startup', '--python', 'art/blender/compare.py', '--', model, ref, out], { encoding: 'utf8' });
const log = `${r.stdout ?? ''}${r.stderr ?? ''}`;
for (const line of log.split('\n')) if (/COMPARE|OVERLAY|PROFILE|HEADS|HEADOV|ROW|Error|Traceback|line \d+/.test(line)) console.log(line.trim());
process.exitCode = r.status ?? 1;
