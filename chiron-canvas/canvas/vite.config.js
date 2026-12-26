import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// `npm run dev` serves the canvas with hot reload on :5173.
// It still talks to the local server on :4747, which Claude Code starts.
export default defineConfig({
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true },
})
