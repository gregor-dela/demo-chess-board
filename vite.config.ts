import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const desktop = process.env.TAURI_ENV_PLATFORM !== undefined

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  clearScreen: !desktop,
  envPrefix: ['VITE_', 'TAURI_'],
  server: {
    port: 3000,
    strictPort: desktop,
    open: !desktop,
    host: desktop && process.env.TAURI_DEV_HOST ? process.env.TAURI_DEV_HOST : undefined,
    watch: {
      ignored: ['**/src-tauri/**']
    }
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
    target: desktop
      ? (process.env.TAURI_ENV_PLATFORM === 'windows' ? 'chrome105' : 'safari13')
      : undefined
  }
})