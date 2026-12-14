import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

/**
 * Unified Cross-Environment UI Test Configuration (Chrome + Windows + Android).
 *
 * Local execution:
 *   npm run test:ui           -> Runs all 3 UI environments (chrome + windows + android)
 *   npm run test:ui:chrome    -> Desktop Chrome Browser UI tests
 *   npm run test:ui:windows   -> Windows Desktop / Electron EXE / WebView2 UI tests
 *   npm run test:ui:android   -> Android Mobile Touch / Capacitor WebView UI tests
 *
 * Note: Core Node unit tests (`src/** /*.test.ts`, `server/*.test.ts`) continue using `tsx --test`
 * and are explicitly excluded here so both runners coexist cleanly without conflicts.
 */
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': rootDir,
    },
  },
  test: {
    globals: false,
    projects: [
      {
        extends: true,
        test: {
          name: 'chrome',
          include: ['tests/ui/chrome.ui.test.ts'],
          environment: 'node',
          env: {
            UI_TARGET_ENV: 'chrome',
          },
        },
      },
      {
        extends: true,
        test: {
          name: 'windows',
          include: ['tests/ui/windows.ui.test.ts'],
          environment: 'node',
          env: {
            UI_TARGET_ENV: 'windows',
          },
        },
      },
      {
        extends: true,
        test: {
          name: 'android',
          include: ['tests/ui/android.ui.test.ts'],
          environment: 'node',
          env: {
            UI_TARGET_ENV: 'android',
          },
        },
      },
    ],
  },
});
