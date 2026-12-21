import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// GitHub Pages serves project sites from /<repo>/. The deploy workflow sets BASE_PATH=/bushido/;
// locally (and on a custom domain later) it's '/'.
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 6000, // Babylon is big; split/trim later if load time matters
    rolldownOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        characters: resolve(import.meta.dirname, 'characters.html'),
        mockups: resolve(import.meta.dirname, 'mockups.html'),
      },
    },
  },
});
