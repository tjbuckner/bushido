// Build character models in Blender (headless): npm run models [-- musashi ...]
// Set BLENDER to override the Blender path.
// A model with a target turnaround in PROJECT then gets that painting projected onto its atlas
// (art/blender/project.py). The targets live in reference/ (not in git): without them the
// procedural paint is kept. Finally art/blender/finish.py applies a hand-painted override from
// art/textures/<model>.png if there is one, else reduces the atlas to a PS1 palette, and writes a
// paint-over guide to logs/uv/<model>-guide.png.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';

const blender = process.env.BLENDER ?? 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe';
const PROJECT: Record<string, string> = {
  'musashi-0': 'reference/musashi/ps1-duelist',
  'yojimbo-0': 'reference/yojimbo/ps1-ronin',
  'yojimbo-1': 'reference/yojimbo/ps1-ronin',
};

function run(args: string[], show: RegExp): boolean {
  const r = spawnSync(blender, ['--background', '--factory-startup', '--python', ...args], { encoding: 'utf8' });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  for (const line of out.split('\n')) if (show.test(line)) console.log(line.trim());
  return r.status === 0;
}

const ids = process.argv.slice(2);
const noProject = ids.includes('--no-project');
const chars = ids.filter((a) => !a.startsWith('--'));
let ok = run(['art/blender/build.py', '--', ...chars], /BUILT|faces|CUSTOM|Error|Traceback|line \d+/);
if (ok && !noProject) {
  for (const [model, ref] of Object.entries(PROJECT)) {
    if (chars.length && !chars.some((c) => model.startsWith(c))) continue;
    if (!existsSync(`${ref}-front.png`)) {
      console.log(`PROJECT ${model}: no target at ${ref}, keeping procedural paint`);
      continue;
    }
    ok = run(['art/blender/project.py', '--', model, ref], /PROJECT|HEAD|Error|Traceback|line \d+/) && ok;
  }
}
if (ok) {
  for (const file of readdirSync('public/models')) {
    if (!file.endsWith('.glb') || file.startsWith('axes')) continue;
    const model = file.slice(0, -4);
    if (chars.length && !chars.some((c) => model.startsWith(c))) continue;
    ok = run(['art/blender/finish.py', '--', model], /TEXTURE|GUIDE|Error|Traceback|line \d+/) && ok;
  }
}
process.exitCode = ok ? 0 : 1;
