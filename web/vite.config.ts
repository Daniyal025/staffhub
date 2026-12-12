/// <reference types="vitest/config" />
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { checkBuildEnv } from './build-env';

const API = 'http://localhost:4000';

export default defineConfig(({ mode, command }) => {
  if (command === 'build')
    checkBuildEnv(mode, { ...loadEnv(mode, process.cwd(), 'VITE_'), ...process.env });
  return {
    plugins: [react(), tailwindcss()],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    server: {
      port: 5173,
      strictPort: true,
      // The API and its signed file links are served through this origin, as Vercel rewrites them in
      // production, so the refresh cookie and every file URL stay first-party.
      proxy: { '/api': API, '/files': API },
    },
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: ['src/test/setup.ts'],
      css: false,
      // Page tests render real routes against a mock API and type like a person, so each is
      // CPU-heavy: half the cores keeps every worker fed when dev servers share the machine.
      maxWorkers: '50%',
      testTimeout: 30_000,
    },
  };
});
