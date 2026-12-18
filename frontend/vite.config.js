import { defineConfig } from 'vite'
export default defineConfig({
  build: { outDir: '../backend/web', emptyOutDir: true },
  server: { proxy: { '/api': 'http://127.0.0.1:8003', '/health': 'http://127.0.0.1:8003' } },
})
