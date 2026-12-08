import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 8673,
    strictPort: true,
    // Local API (npm run dev:api) runs on 8787
    proxy: { '/api': 'http://localhost:8787' },
  },
});
