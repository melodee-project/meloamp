import { createRequire } from 'node:module';
import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';

const require = createRequire(import.meta.url);
// The Electron shell owns the loopback relay; the dev server mounts the same
// module so browser development hits the identical same-origin API path.
type MelodeeRelayModule = {
  createMelodeeRelay: (options: {
    load: () => string | null;
    save: (baseUrl: string | null) => void;
    loadTrust?: () => boolean;
    saveTrust?: (allowUntrustedCertificate: boolean) => void;
    log?: (message: string) => void;
  }) => Plugin;
};
const { createMelodeeRelay } = require('../electron/melodeeRelay.js') as MelodeeRelayModule;

/**
 * Serve `/relay/...` in `vite dev` exactly like the packaged shell does, so the
 * renderer never talks to a Melodee server cross-origin. The dev target lives in
 * memory only: the app pushes its configured server URL on start.
 */
function melodeeRelay(): Plugin {
  let baseUrl: string | null = null;
  let allowUntrustedCertificate = false;
  return {
    name: 'melodee-relay',
    configureServer(server) {
      server.middlewares.use(
        createMelodeeRelay({
          load: () => baseUrl,
          save: (next) => {
            baseUrl = next;
          },
          loadTrust: () => allowUntrustedCertificate,
          saveTrust: (next) => {
            allowUntrustedCertificate = next;
          },
          log: (message) => server.config.logger.info(`[relay] ${message}`),
        }) as never,
      );
    },
  };
}

/**
 * One config for dev, build, and tests.
 *
 * The app is served from the Electron shell at the site root, but relative
 * asset paths keep `vite preview` and direct `file://` inspection working too.
 *
 * There is no API base URL to configure: every request goes to the same-origin
 * loopback relay (`/relay/...`). `VITE_MELODEE_SERVER_URL` merely pre-fills the
 * Melodee server the app points the relay at on first run.
 */
export default defineConfig({
  plugins: [react(), melodeeRelay()],
  base: './',
  envPrefix: ['VITE_'],
  build: {
    outDir: 'build',
    sourcemap: false,
    // MUI + router produce a single large vendor chunk; the warning is noise here.
    chunkSizeWarningLimit: 1500,
  },
  server: {
    port: 3000,
  },
  preview: {
    port: 3000,
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/setupTests.ts'],
    css: false,
    include: ['src/**/*.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov', 'json-summary'],
      reportsDirectory: './coverage',
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        'src/**/*.d.ts',
        'src/index.tsx',
        'src/setupTests.ts',
        'src/**/*.test.{ts,tsx}',
        'src/**/*.spec.{ts,tsx}',
        'src/vite-env.d.ts',
      ],
      thresholds: {
        lines: 49,
        statements: 48,
        functions: 38,
        branches: 40,
        'src/api.ts': { lines: 100, statements: 95, functions: 100, branches: 90 },
        'src/queueStore.ts': { lines: 95, statements: 95, functions: 95, branches: 80 },
        'src/settings.ts': { lines: 90, statements: 80, functions: 80, branches: 45 },
        'src/storage.ts': { lines: 80, statements: 80, functions: 80, branches: 80 },
        'src/themes/registry.ts': { lines: 90, statements: 90, functions: 90, branches: 90 },
        'src/types/settings.ts': { lines: 90, statements: 90, functions: 90, branches: 90 },
        'src/utils/*.ts': { lines: 80, statements: 80, functions: 90, branches: 80 },
      },
    },
  },
});
