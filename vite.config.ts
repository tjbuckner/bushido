import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';

/** Dev server only: the game POSTs human-played match logs here; they land in logs/play/ (gitignored). */
function playLog(): Plugin {
  return {
    name: 'play-log',
    configureServer(server) {
      server.middlewares.use('/__playlog', (req, res) => {
        let body = '';
        req.on('data', (c: Buffer) => { body += c; if (body.length > 5e6) req.destroy(); });
        req.on('end', () => {
          try {
            const log = JSON.parse(body) as { id: string };
            const dir = resolve(import.meta.dirname, 'logs/play');
            mkdirSync(dir, { recursive: true });
            writeFileSync(resolve(dir, `${String(log.id).replace(/[^\w-]/g, '')}.json`), JSON.stringify(log, null, 1));
            res.statusCode = 204;
          } catch { res.statusCode = 400; }
          res.end();
        });
      });
    },
  };
}
/**
 * Dev server only, for paint.html: save a painted atlas (to art/textures/<model>.png, the hand-painted
 * override finish.py keeps, and public/models/<model>.png, which the game loads) and list the
 * reference images in reference/<id>/ (gitignored; served by the dev server, never built).
 */
function paintTool(): Plugin {
  const root = import.meta.dirname;
  return {
    name: 'paint-tool',
    configureServer(server) {
      server.middlewares.use('/__paint/save', (req, res) => {
        const model = new URL(req.url ?? '', 'http://x').searchParams.get('model') ?? '';
        if (req.method !== 'POST' || !/^[a-z]+-\d+$/.test(model)) { res.statusCode = 400; res.end('bad model'); return; }
        let body = '';
        req.on('data', (c: Buffer) => { body += c; if (body.length > 2e7) req.destroy(); });
        req.on('end', () => {
          const m = /^data:image\/png;base64,(.+)$/.exec(body);
          if (!m) { res.statusCode = 400; res.end('not a png'); return; }
          const png = Buffer.from(m[1]!, 'base64');
          mkdirSync(resolve(root, 'art/textures'), { recursive: true });
          writeFileSync(resolve(root, 'art/textures', model + '.png'), png);
          writeFileSync(resolve(root, 'public/models', model + '.png'), png);
          res.statusCode = 204; res.end();
        });
      });
      server.middlewares.use('/__paint/refs', (req, res) => {
        const id = new URL(req.url ?? '', 'http://x').searchParams.get('id') ?? '';
        const dir = resolve(root, 'reference', id.replace(/[^\w-]/g, ''));
        const names = id && existsSync(dir) ? readdirSync(dir).filter((n) => /\.(png|jpe?g|webp)$/i.test(n)).sort((a, b) => Number(!a.startsWith('ps1')) - Number(!b.startsWith('ps1')) || a.localeCompare(b)) : [];
        res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(names));
      });
    },
  };
}
import { defineConfig } from 'vite';
import { execSync } from 'node:child_process';

/** Online peers compare this so a stale tab (an older deploy) can't play a newer one and desync. */
function buildId(): string {
  try { return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return 'dev'; }
}

// GitHub Pages serves project sites from /<repo>/. The deploy workflow sets BASE_PATH=/bushido/;
// locally (and on a custom domain later) it's '/'.
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  plugins: [playLog(), paintTool()],
  define: { __BUILD_ID__: JSON.stringify(buildId()) },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 6000, // Babylon is big; split/trim later if load time matters
    rolldownOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        characters: resolve(import.meta.dirname, 'characters.html'),
        mockups: resolve(import.meta.dirname, 'mockups.html'),
        anims: resolve(import.meta.dirname, 'anims.html'),
        tools: resolve(import.meta.dirname, 'tools.html'),
        frames: resolve(import.meta.dirname, 'frames.html'),
        experiment: resolve(import.meta.dirname, 'experiment.html'),
        voice: resolve(import.meta.dirname, 'voice.html'),
        paint: resolve(import.meta.dirname, 'paint.html'),
      },
    },
  },
});
