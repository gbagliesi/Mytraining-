import { version } from './package.json' with { type: 'json' };
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  define: { __VERSION__: JSON.stringify(version) },
  plugins: [
    react(),
    // Only in the published page: the development server needs inline scripts.
    { name: 'csp', apply: 'build', transformIndexHtml: () => [{ tag: 'meta', injectTo: 'head-prepend', attrs: { 'http-equiv': 'Content-Security-Policy', content: "default-src 'self'; script-src 'self' https://www.youtube.com; frame-src https://www.youtube.com https://www.youtube-nocookie.com; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self' data: blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'" } }] },
    VitePWA({
      registerType: 'prompt', injectRegister: false,
      includeAssets: ['icone/*.png', 'icone/*.svg', 'licenze.txt'],
      manifest: {
        id: './', name: 'Mytraining', short_name: 'Mytraining', lang: 'it', description: 'Allenamenti guidati per cyclette, tapis roulant, ellittica e vogatore.',
        display: 'fullscreen', display_override: ['fullscreen', 'standalone'], orientation: 'any', theme_color: '#14181b', background_color: '#14181b', categories: ['health', 'fitness', 'sports'], start_url: './', scope: './',
        icons: [{ src: 'icone/192.png', sizes: '192x192', type: 'image/png' }, { src: 'icone/512.png', sizes: '512x512', type: 'image/png' }, { src: 'icone/512-maschera.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }],
      },
      workbox: { globPatterns: ['**/*.{js,css,html,webp,glb,json,woff2,svg,png,mp3}'], globIgnores: ['filmati/**'], navigateFallbackDenylist: [/\.\w+$/], maximumFileSizeToCacheInBytes: 6e6, cleanupOutdatedCaches: true },
    }),
  ],
  build: { target: ['chrome92', 'safari16.4'], chunkSizeWarningLimit: 1200 },
});
