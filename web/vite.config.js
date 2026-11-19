import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { resolve } from 'path';

export default defineConfig({
  plugins: [
    vue(),
    {
      name: 'check-page-entries',
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          if (/^\/check(?:\/(?:pc|mobile))?\/?(?:\?|$)/.test(req.url)) {
            req.url = '/check.html' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
          }
          next();
        });
      },
    },
  ],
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