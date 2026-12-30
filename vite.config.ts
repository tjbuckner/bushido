import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';

/** Dev server only: the game POSTs human-played match logs here; they land in logs/play/ (gitignored). */
function playLog(): Plugin {
  return {
    name: 'play-log',
    // A saved course hole (the editor) must not live-reload open pages: the editor would reload mid-edit.
    // The game picks the new file up on its next load (the editor's Play reloads it).
    handleHotUpdate(ctx) { if (ctx.file.replace(/\\/g, '/').includes('/src/golf/course/')) return []; },
    configureServer(server) {
      // Frame-rate samples (every 5 s from the game page): one JSON line each, logs/perf/<session>.jsonl.
      server.middlewares.use('/__perflog', (req, res) => {
        let body = '';
        req.on('data', (c: Buffer) => { body += c; if (body.length > 1e5) req.destroy(); });
        req.on('end', () => {
          try {
            const s = JSON.parse(body) as { session: string };
            const dir = resolve(import.meta.dirname, 'logs/perf');
            mkdirSync(dir, { recursive: true });
            appendFileSync(resolve(dir, `${String(s.session).replace(/[^\w-]/g, '')}.jsonl`), JSON.stringify(s) + '\n');
            res.statusCode = 204;
          } catch { res.statusCode = 400; }
          res.end();
        });
      });
      // Mini-golf: every finished hole of a session (src/golf/main.ts), for scripts/golf-stats.ts.
      server.middlewares.use('/__golflog', (req, res) => {
        let body = '';
        req.on('data', (c: Buffer) => { body += c; if (body.length > 1e6) req.destroy(); });
        req.on('end', () => {
          try {
            const log = JSON.parse(body) as { id: string; holes: unknown[] };
            const dir = resolve(import.meta.dirname, 'logs/golf');
            mkdirSync(dir, { recursive: true });
            writeFileSync(resolve(dir, `${String(log.id).replace(/[^\w-]/g, '')}.json`), JSON.stringify(log.holes, null, 1));
            res.statusCode = 204;
          } catch { res.statusCode = 400; }
          res.end();
        });
      });
      // Mini-golf hole editor (golf/edit.html): GET /__golfhole?n=3 reads src/golf/course/3.json, POST writes it.
      // The editor formats the file (holefile.ts formatHole); this only checks it's a hole before writing.
      server.middlewares.use('/__golfhole', (req, res) => {
        const n = Number(new URL(req.url ?? '', 'http://x').searchParams.get('n'));
        if (!Number.isInteger(n) || n < 1 || n > 9) { res.statusCode = 400; res.end('n must be 1-9'); return; }
        const file = resolve(import.meta.dirname, 'src/golf/course', `${n}.json`);
        if (req.method !== 'POST') { res.setHeader('Content-Type', 'application/json'); res.end(readFileSync(file)); return; }
        let body = '';
        req.on('data', (c: Buffer) => { body += c; if (body.length > 1e6) req.destroy(); });
        req.on('end', () => {
          try {
            const h = JSON.parse(body) as { name?: unknown; par?: unknown; tee?: unknown; cup?: unknown; walls?: unknown };
            if (typeof h.name !== 'string' || typeof h.par !== 'number' || !h.tee || !h.cup || !Array.isArray(h.walls)) throw new Error('not a hole');
            writeFileSync(file, body);
            res.statusCode = 204; res.end();
          } catch (e) { res.statusCode = 400; res.end(String(e)); }
        });
      });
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
 * Dev server only, for paint.html: painted atlas candidates (save / list / use / back to default) and the
 * reference images in reference/<id>/ (gitignored; served by the dev server, never built).
 */
function paintTool(): Plugin {
  const root = import.meta.dirname;
  return {
    name: 'paint-tool',
    configureServer(server) {
      // Candidates: every Save is a new PNG in art/textures/candidates/<model>/; "use" makes one live
      // (art/textures/<model>.png, which finish.py keeps, + public/models/<model>.png, which the game
      // loads); "default" goes back to the generated texture (kept as candidates/<model>/generated.png
      // the first time anything goes live).
      const paths = (model: string) => {
        const cand = resolve(root, 'art/textures/candidates', model);
        return { cand, live: resolve(root, 'art/textures', model + '.png'), game: resolve(root, 'public/models', model + '.png'), generated: resolve(cand, 'generated.png') };
      };
      const args = (req: { url?: string }) => {
        const u = new URL(req.url ?? '', 'http://x').searchParams;
        const model = u.get('model') ?? '', name = u.get('name') ?? '';
        return { model: /^[a-z]+-\d+$/.test(model) ? model : '', name: /^[\w-]{1,60}$/.test(name) ? name : '' };
      };
      const fail = (res: { statusCode: number; end: (s?: string) => void }, why: string) => { res.statusCode = 400; res.end(why); };
      server.middlewares.use('/__paint/save', (req, res) => {
        const { model, name } = args(req);
        if (req.method !== 'POST' || !model || !name || name === 'generated') { fail(res, 'bad model or name'); return; }
        let body = '';
        req.on('data', (c: Buffer) => { body += c; if (body.length > 2e7) req.destroy(); });
        req.on('end', () => {
          const m = /^data:image\/png;base64,(.+)$/.exec(body);
          if (!m) { fail(res, 'not a png'); return; }
          const P = paths(model);
          mkdirSync(P.cand, { recursive: true });
          writeFileSync(resolve(P.cand, name + '.png'), Buffer.from(m[1]!, 'base64'));
          res.statusCode = 204; res.end();
        });
      });
      server.middlewares.use('/__paint/list', (req, res) => {
        const { model } = args(req);
        if (!model) { fail(res, 'bad model'); return; }
        const P = paths(model);
        const live = existsSync(P.live) ? readFileSync(P.live) : null;
        const list = existsSync(P.cand) ? readdirSync(P.cand).filter((n) => n.endsWith('.png')).map((n) => ({
          name: n.slice(0, -4), live: !!live && readFileSync(resolve(P.cand, n)).equals(live), time: statSync(resolve(P.cand, n)).mtimeMs,
        })).sort((a, b) => b.time - a.time) : [];
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ candidates: list, override: !!live }));
      });
      server.middlewares.use('/__paint/use', (req, res) => {
        const { model, name } = args(req);
        const P = paths(model);
        const src = model && name ? resolve(P.cand, name + '.png') : '';
        if (req.method !== 'POST' || !src || !existsSync(src)) { fail(res, 'no such candidate'); return; }
        mkdirSync(P.cand, { recursive: true });
        if (!existsSync(P.live) && !existsSync(P.generated) && existsSync(P.game)) copyFileSync(P.game, P.generated);
        copyFileSync(src, P.live);
        copyFileSync(src, P.game);
        res.statusCode = 204; res.end();
      });
      server.middlewares.use('/__paint/default', (req, res) => {
        const { model } = args(req);
        const P = paths(model);
        if (req.method !== 'POST' || !model) { fail(res, 'bad model'); return; }
        if (existsSync(P.live)) rmSync(P.live);
        if (existsSync(P.generated)) copyFileSync(P.generated, P.game);
        res.statusCode = 204; res.end();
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
        golf: resolve(import.meta.dirname, 'golf/index.html'),
        golfEdit: resolve(import.meta.dirname, 'golf/edit.html'),
      },
    },
  },
});
