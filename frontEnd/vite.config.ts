import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import mdPlugin from './src/vite-plugin-md'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  worker: { format: 'es' },
  // Avoid a dev-server reload when the first local export starts its worker.
  optimizeDeps: { include: ['taglib-wasm'] },
  plugins: [
    vue(),
    mdPlugin(),
    {
      name: 'third-party-notices',
      generateBundle() {
        for (const file of ['LICENSE', 'NOTICE', 'legal/COPYING.LGPL']) {
          this.emitFile({
            type: 'asset',
            fileName: 'licenses/taglib-wasm/' + file,
            source: readFileSync(new URL('./node_modules/taglib-wasm/' + file, import.meta.url)),
          })
        }
        for (const [pkg, name] of [['@lucide/vue', 'lucide'], ['@fontsource-variable/noto-sans-sc', 'noto-sans-sc']]) {
          this.emitFile({
            type: 'asset',
            fileName: 'licenses/' + name + '.txt',
            source: readFileSync(new URL('./node_modules/' + pkg + '/LICENSE', import.meta.url)),
          })
        }
      },
    },
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    }
  },
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:3030/'
    }
  },
  build: {
    outDir: 'static',
    rollupOptions: {
      output: {
        // Keep the Vue runtime cacheable independently of the application.
        manualChunks(id) {
          if (/\/node_modules\/(?:@vue|vue|vue-router|pinia)\//.test(id)) return 'vue-runtime'
        }
      }
    },
  },
  base: "./"
})
