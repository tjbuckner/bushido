/**
 * Generate images with Google's Gemini image models (Nano Banana) for concept art / references.
 * Needs GEMINI_API_KEY in the environment (create one at https://aistudio.google.com).
 *   npx tsx scripts/gen-image.ts --list                       (image-capable models on this key)
 *   npx tsx scripts/gen-image.ts "prompt" out/dir [--model id] [--ref image.png ...] [--n 2]
 * Reference images (e.g. film stills) are sent along to guide the result. Outputs PNGs.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';

const KEY = process.env.GEMINI_API_KEY;
if (!KEY) { console.error('GEMINI_API_KEY is not set'); process.exit(1); }
const API = 'https://generativelanguage.googleapis.com/v1beta';
const args = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };

async function call(path: string, body?: unknown) {
  const res = await fetch(`${API}/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'x-goog-api-key': KEY!, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json() as Record<string, unknown>;
  if (!res.ok) throw new Error(`${res.status}: ${JSON.stringify(json).slice(0, 600)}`);
  return json;
}

if (args[0] === '--list') {
  const r = await call('models?pageSize=200') as { models: { name: string; displayName: string }[] };
  for (const m of r.models.filter((m) => /image|banana/i.test(m.name + m.displayName))) console.log(m.name.replace('models/', ''), '·', m.displayName);
  process.exit(0);
}

const prompt = args[0];
const outDir = args[1] ?? 'reference/concepts';
if (!prompt) { console.error('usage: gen-image.ts "prompt" outDir [--model id] [--ref img ...] [--n 2]'); process.exit(1); }
const model = flag('--model') ?? 'gemini-2.5-flash-image';
const n = Number(flag('--n') ?? 1);
const refs = args.flatMap((a, i) => (a === '--ref' ? [args[i + 1]!] : []));
const mime = (f: string) => ({ '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' } as Record<string, string>)[extname(f).toLowerCase()] ?? 'image/png';
const parts = [
  { text: prompt },
  ...refs.map((f) => ({ inlineData: { mimeType: mime(f), data: readFileSync(f).toString('base64') } })),
];

mkdirSync(outDir, { recursive: true });
for (let k = 0; k < n; k++) {
  const r = await call(`models/${model}:generateContent`, {
    contents: [{ parts }],
    generationConfig: { responseModalities: ['IMAGE', 'TEXT'] },
  }) as { candidates?: { content?: { parts?: { inlineData?: { data: string }; text?: string }[] } }[] };
  for (const p of r.candidates?.[0]?.content?.parts ?? []) {
    if (p.inlineData) {
      const file = join(outDir, `concept-${Date.now()}-${k}.png`);
      writeFileSync(file, Buffer.from(p.inlineData.data, 'base64'));
      console.log('saved', file);
    } else if (p.text) console.log('model says:', p.text.slice(0, 300));
  }
}
