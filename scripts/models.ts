// Build character models in Blender (headless): npm run models [-- musashi ...]
// Set BLENDER to override the Blender path.
import { spawnSync } from 'node:child_process';

const blender = process.env.BLENDER ?? 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe';
const ids = process.argv.slice(2);
const r = spawnSync(blender, ['--background', '--factory-startup', '--python', 'art/blender/build.py', '--', ...ids], { encoding: 'utf8' });
const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
for (const line of out.split('\n')) if (/BUILT|faces|Error|Traceback|line \d+/.test(line)) console.log(line.trim());
process.exitCode = r.status ?? 1;
