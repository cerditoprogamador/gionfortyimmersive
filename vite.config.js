import { defineConfig } from 'vite'

export default defineConfig({
  server: {
    port: 5200,
    open: true,
  },
  build: {
    outDir: 'dist',
  },
})
