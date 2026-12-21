import { fileURLToPath } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [
    vue(),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./app', import.meta.url)),
    },
  },
  test: {
    // Nuxt auto-imports do not exist here, so tests import what they need
    // explicitly. Everything tested runs without a Nuxt runtime.
    include: ['app/**/*.test.ts', 'server/**/*.test.ts'],
  },
})
