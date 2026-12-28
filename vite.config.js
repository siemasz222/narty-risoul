import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json' with { type: 'json' };

// numer wersji z package.json: 1.1.0 → „1.1” (przy każdym wgraniu na stronę dostaje tag v1.1 w repo)
const VERSION = pkg.version.replace(/\.0$/, '');

export default defineConfig({
  base: './',
  define: { __VERSION__: JSON.stringify(VERSION), __BUILD__: JSON.stringify(new Date().toISOString().slice(0, 16).replace('T', ' ')) },
  build: { chunkSizeWarningLimit: 1500 },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/*.png'],
      manifest: {
        name: 'Ski Dream Team Risoul',
        short_name: 'Ski Dream Team',
        description: 'Ski Dream Team: nasza aplikacja na wyjazd do Risoul',
        lang: 'pl',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#1f5bff',
        theme_color: '#3b2bd9',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,woff2}'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        navigateFallbackDenylist: [/\/data\//],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.hostname === 'tiles.openfreemap.org',
            handler: 'CacheFirst',
            options: { cacheName: 'map-tiles', expiration: { maxEntries: 5000, maxAgeSeconds: 60 * 86400 }, cacheableResponse: { statuses: [0, 200] } },
          },
          {
            urlPattern: ({ url }) => url.pathname.endsWith('/data/graph.json') || url.pathname.endsWith('/data/ski.geojson') || url.pathname.endsWith('/data/missing.geojson'),
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'ski-data' },
          },
          {
            urlPattern: ({ url }) => url.pathname.endsWith('/data/status.json'),
            handler: 'NetworkFirst',
            options: { cacheName: 'status', networkTimeoutSeconds: 6 },
          },
        ],
      },
    }),
  ],
});
