import { defineConfig } from 'vite';

// GitHub Pages serves project sites from /<repo>/. The deploy workflow sets BASE_PATH=/bushido/;
// locally (and on a custom domain later) it's '/'.
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  build: { target: 'es2022' },
});
