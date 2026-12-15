import { defineConfig } from 'vite';

export default defineConfig({
  // Relative paths, so the built game works from any web address
  // (for example https://your-name.github.io/zen-garden/).
  base: './',
  build: {
    chunkSizeWarningLimit: 12000, // three.js + physics make one big file; that's fine
  },
});
