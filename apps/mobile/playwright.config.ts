import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

// The app, run in a real browser: its web export against the API on a fresh, seeded database.
// `bun run e2e` resets E2E_DATABASE_URL, so it must name a disposable database (hostels_e2e by default).

const API_PORT = Number(process.env.E2E_API_PORT ?? 4300);
const APP_PORT = 8081; // the app origin the API's CORS allows by default
const API_URL = `http://localhost:${API_PORT}`;
const DATABASE_URL = process.env.E2E_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/hostels_e2e';
if (!/\/hostels_e2e\w*$/.test(DATABASE_URL)) throw new Error(`Refusing to reset ${DATABASE_URL}: use a disposable hostels_e2e database`);
process.env.E2E_API_URL ??= API_URL;

const chromium = process.env.PW_CHROMIUM_PATH ?? (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);

export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${APP_PORT}`,
    trace: 'retain-on-failure',
    // A phone-sized screen, with touch, as the app is used.
    ...devices['Pixel 7'],
    launchOptions: chromium ? { executablePath: chromium } : {},
  },
  webServer: [
    {
      command: 'bun run src/db/seed.ts --reset && bun run src/e2e-server.ts',
      cwd: '../api',
      url: `${API_URL}/`,
      env: { DATABASE_URL, PORT: String(API_PORT), JOBS: 'off', ADMIN_PHONES: '9000000001', API_PUBLIC_URL: API_URL, RATE_LIMIT_FACTOR: '50' },
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: 'bunx expo export --platform web --output-dir dist/e2e && bun run e2e/serve.ts',
      url: `http://localhost:${APP_PORT}/`,
      env: { EXPO_PUBLIC_API_URL: API_URL, MOBILE_DIST: 'dist/e2e', MOBILE_PORT: String(APP_PORT) },
      reuseExistingServer: false,
      timeout: 300_000,
    },
  ],
});
