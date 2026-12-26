/// <reference types="vitest/config" />
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { checkBuildEnv } from './build-env';

const API = 'http://localhost:4000';

export default defineConfig(({ mode, command }) => {
  // index.html takes its title from this. A production build must name the product itself.
  const env = { ...loadEnv(mode, process.cwd(), 'VITE_'), ...process.env };
  if (command === 'build') checkBuildEnv(mode, env);
  if (!env.VITE_PRODUCT_NAME?.trim()) process.env.VITE_PRODUCT_NAME = 'StaffHub';
  return {
    plugins: [react(), tailwindcss()],
    build: {
      rolldownOptions: {
        // The portal, and the page that shows the mobile app in a phone frame.
        input: ['index.html', 'm/index.html'],
        output: {
          // The libraries every page needs, in long-cached chunks of their own; each area's code
          // and its own libraries (charts, tables) load with its first page.
          codeSplitting: {
            groups: [
              {
                name: 'react',
                test: /node_modules[\\/](react|react-dom|scheduler|react-router)[\\/]/,
              },
              {
                name: 'query',
                test: /node_modules[\\/]@tanstack[\\/](react-query|query-core)[\\/]/,
              },
              { name: 'radix', test: /node_modules[\\/](radix-ui|@radix-ui)[\\/]/ },
            ],
          },
        },
      },
    },
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    server: {
      port: 5173,
      strictPort: true,
      // The API and its signed file links are served through this origin, as the edge
      // Worker does in production, so the refresh cookie and every file URL stay first-party.
      proxy: { '/api': API, '/files': API },
    },
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: ['src/test/setup.ts'],
      // Playwright's end-to-end specs run with `npm run e2e`, against real servers.
      exclude: ['e2e/**', 'e2e-stack/**', 'node_modules/**', 'dist/**'],
      css: false,
      // Page tests render real routes against a mock API and type like a person, so each is
      // CPU-heavy: half the cores keeps every worker fed when dev servers share the machine.
      maxWorkers: '50%',
      testTimeout: 30_000,
    },
  };
});
