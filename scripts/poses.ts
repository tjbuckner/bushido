// Dump the solved skeleton for every pose a fighter shows (guards, each attack's key frames, idle,
// victory) to logs/poses/joints.json, fighter-local game coordinates. art/blender/poses.py renders
// the model in each pose and measures how deep the arms go into the body:  npm run poses
import { mkdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { KATANA } from '../src/sim/data/katana';
import { createFighter } from '../src/sim/fighter';
import { guardPose, poseOf, solvePose } from '../src/sim/skeleton';
import type { Joints } from '../src/sim/skeleton';
import { idlePose, victoryPose } from '../src/render/anim';
import { KATANA_LOOK } from '../src/render/weapons';

const poses: Record<string, Joints> = {};
const solve = (p: ReturnType<typeof guardPose>) => solvePose(p, KATANA.offHand);
for (const st of ['high', 'mid', 'low'] as const) poses[`guard-${st}`] = solve(guardPose(KATANA, st));
poses['crouch'] = solve(guardPose(KATANA, 'low', true));
const all = process.argv.includes('--all');      // every frame of every move (numbers; renders the worst)
const f = createFighter(0, 0, KATANA, 0, 1);
for (const m of KATANA.moves) {
  f.stance = m.stance;
  const total = m.startup + m.active + m.recovery;
  const key: Record<string, number> = all ? Object.fromEntries(Array.from({ length: total }, (_, i) => [`f${String(i).padStart(2, '0')}`, i])) : { windup: m.startup, strike: m.startup + Math.floor(m.active / 2), follow: m.startup + m.active - 1, recover: m.startup + m.active + Math.floor(m.recovery / 2) };
  for (const [name, frame] of Object.entries(key)) {
    f.state = { t: 'attack', move: m, frame, startTick: 0, hasHit: false };
    poses[`${m.id.replace('katana.', '')}-${name}`] = solve(poseOf(f));
  }
}
poses['idle'] = solve(idlePose(KATANA_LOOK, 'mid', 1.3));
for (const t of [0.6, 1.4, 2.0, 2.5, 3.0, 3.5]) poses[`victory-${t}`] = solve(victoryPose(KATANA_LOOK, t));

mkdirSync('logs/poses', { recursive: true });
writeFileSync('logs/poses/joints.json', JSON.stringify(poses));
console.log(`POSES ${Object.keys(poses).length} -> logs/poses/joints.json`);

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const model = args[0] ?? 'musashi-0';
const only = args[1] ?? '';
const blender = process.env.BLENDER ?? 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe';
const r = spawnSync(blender, ['--background', '--factory-startup', '--python', 'art/blender/poses.py', '--', model, only], { encoding: 'utf8' });
for (const line of `${r.stdout}${r.stderr}`.split('\n')) if (/CLIP|SHEET|Error|Traceback|line \d+/.test(line)) console.log(line.trim());
process.exitCode = r.status ?? 1;
