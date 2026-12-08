import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 8673,
    strictPort: true,
    // Local API (npm run dev:api) runs on 8787
    proxy: { '/api': 'http://localhost:8787' },
  },
  test: {
    // Maths and API tests run in Node; React component tests run in a simulated browser.
    projects: [
      { extends: true, test: { name: 'node', environment: 'node', include: ['shared/**/*.test.*', 'server/**/*.test.*'] } },
      { extends: true, test: { name: 'dom', environment: 'jsdom', include: ['src/**/*.test.*'], setupFiles: ['src/test/setup.js'] } },
    ],
    coverage: { include: ['shared/**', 'server/**', 'src/**'], exclude: ['**/*.test.*', 'src/test/**'] },
  },
});
