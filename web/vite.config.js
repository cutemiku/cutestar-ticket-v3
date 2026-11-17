import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { resolve } from 'path';

export default defineConfig({
  plugins: [vue()],
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        portal: resolve(__dirname, 'index.html'),
        admin: resolve(__dirname, 'admin.html'),
        check: resolve(__dirname, 'check.html'),
        sell: resolve(__dirname, 'sell.html'),
        cn: resolve(__dirname, 'cn.html'),
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000',
      '/search.php': 'http://localhost:3000',
      '/ping.php': 'http://localhost:3000',
    },
  },
});