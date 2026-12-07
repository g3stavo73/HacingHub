import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const packageJson = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
) as { version: string };

export default defineConfig(({ mode }) => ({
  base: process.env.VITE_BASE ?? (mode === 'pages' ? '/HacingHub/app/' : '/'),
  define: {
    __HACINGHUB_STANDALONE__: JSON.stringify(mode === 'standalone' || mode === 'pages'),
    __HACINGHUB_VERSION__: JSON.stringify(packageJson.version),
  },
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 12003,
    allowedHosts: true,
    proxy: {
      '/api': 'http://127.0.0.1:12000',
      '/healthz': 'http://127.0.0.1:12000',
      '/readyz': 'http://127.0.0.1:12000',
      '/metrics': 'http://127.0.0.1:12000',
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
  },
}));
