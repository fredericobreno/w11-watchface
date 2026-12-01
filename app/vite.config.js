import { defineConfig } from 'vite';

// The app imports the shared pure-JS libs from ../dial and ../sender.
// Relative base so the build works under any path (e.g. GitHub Pages at /<repo>/).
const config = defineConfig({
  base: './',
  server: { port: 5173, fs: { allow: ['..'] } },
  build: { outDir: 'dist', emptyOutDir: true },
});

export default config;
