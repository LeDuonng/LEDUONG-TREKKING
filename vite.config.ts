import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [tailwindcss()],
  base: './',
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    sourcemap: false,
    cssCodeSplit: true,
    assetsInlineLimit: 4096,
    rollupOptions: {
      output: {
        manualChunks: {
          'maplibre': ['maplibre-gl', 'pmtiles'],
          'capacitor': ['@capacitor/core', '@capacitor/splash-screen'],
          'icons': ['lucide']
        }
      }
    }
  },
  server: { host: '0.0.0.0', port: 5173, strictPort: true }
});
