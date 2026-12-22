import { mkdirSync, writeFileSync } from 'node:fs';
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
  plugins: [playLog()],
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
      },
    },
  },
});
