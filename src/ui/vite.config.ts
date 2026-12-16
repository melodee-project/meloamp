import { createRequire } from 'node:module';
import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';

// The Electron shell owns the loopback relay; the dev server mounts the same
// module so browser development hits the identical same-origin API path. The
// module is loaded lazily: `vite build` and the test runner must not require
// the Electron dependency tree (express) just to load this config.
type MelodeeRelayModule = {
  createMelodeeRelay: (options: {
    load: () => string | null;
    save: (baseUrl: string | null) => void;
    loadTrust?: () => boolean;
    saveTrust?: (allowUntrustedCertificate: boolean) => void;
    log?: (message: string) => void;
  }) => Plugin;
};

function loadMelodeeRelayModule(): MelodeeRelayModule | null {
  try {
    const require = createRequire(import.meta.url);
    return require('../electron/melodeeRelay.js') as MelodeeRelayModule;
  } catch {
    return null;
  }
}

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
      const relayModule = loadMelodeeRelayModule();
      if (!relayModule) {
        server.config.logger.warn(
          '[relay] could not load ../electron/melodeeRelay.js (install the src/electron dependencies); the loopback relay is unavailable in the dev server',
        );
        return;
      }
      server.middlewares.use(
        relayModule.createMelodeeRelay({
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
    rollupOptions: {
      output: {
        // Keep each vendor chunk under Vite's default size warning threshold
        // instead of raising the limit to hide the single-bundle warning.
        codeSplitting: {
          groups: [
            { name: 'vendor-react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 30 },
            { name: 'vendor-mui', test: /node_modules[\\/](@mui|@emotion)[\\/]/, priority: 20 },
            { name: 'vendor-i18n', test: /node_modules[\\/](i18next|react-i18next)[\\/]/, priority: 15 },
            { name: 'vendor', test: /node_modules[\\/]/, priority: 10 },
          ],
        },
      },
    },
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
        lines: 51,
        statements: 50,
        functions: 40,
        branches: 42,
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
