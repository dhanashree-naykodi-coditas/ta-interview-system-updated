import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The built files are served by the API from the same origin (no CORS). The content-security policy
// forbids inline scripts and styles, so nothing here may emit them.
export default defineConfig({
  plugins: [react()],
  build: { outDir: 'dist', sourcemap: true, cssCodeSplit: false },
  server: { proxy: { '/api': 'http://localhost:3000' } },
});
