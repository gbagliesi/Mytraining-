import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt', injectRegister: false,
      includeAssets: ['icone/*.png', 'icone/*.svg'],
      manifest: {
        id: './', name: 'Mytraining', short_name: 'Mytraining', lang: 'it', description: 'Allenamenti guidati per cyclette, tapis roulant, ellittica e vogatore.',
        display: 'fullscreen', display_override: ['fullscreen', 'standalone'], orientation: 'any', theme_color: '#14181b', background_color: '#14181b', categories: ['health', 'fitness', 'sports'], start_url: './', scope: './',
        icons: [{ src: 'icone/192.png', sizes: '192x192', type: 'image/png' }, { src: 'icone/512.png', sizes: '512x512', type: 'image/png' }, { src: 'icone/512-maschera.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }],
      },
      workbox: { globPatterns: ['**/*.{js,css,html,webp,glb,json,woff2,svg,png}'], maximumFileSizeToCacheInBytes: 6e6, cleanupOutdatedCaches: true },
    }),
  ],
  build: { target: ['chrome92', 'safari16.4'], chunkSizeWarningLimit: 1200 },
});
