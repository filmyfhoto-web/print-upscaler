import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' ให้ Electron โหลดไฟล์จาก file:// ได้
export default defineConfig({
  base: './',
  plugins: [react()],
  server: { port: 5173, strictPort: true },
  build: { outDir: 'dist', target: 'es2022', chunkSizeWarningLimit: 2500 },
  test: { environment: 'jsdom', include: ['test/**/*.test.ts'] },
} as never);
