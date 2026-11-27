import { defineConfig } from 'vite';

// Configuration partagée : version web (navigateur) et version bureau (Tauri).
const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  base: './',
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
  },
  envPrefix: ['VITE_', 'TAURI_ENV_*'],
  build: {
    outDir: 'dist',
    rollupOptions: {
      // Deux pages : la vue présentateur et l'écran public (projecteur).
      input: { index: 'index.html', ecran: 'public.html' },
    },
  },
});
