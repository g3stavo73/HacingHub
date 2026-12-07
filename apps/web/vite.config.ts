import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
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
});
