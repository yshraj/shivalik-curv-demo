import { defineConfig, devices } from '@playwright/test';

// Software GL (SwiftShader) keeps the suite hermetic on CI and headless machines.
// CHROME_BIN may point at a cached Chromium/headless shell when the pinned browser is not installed.
const launchOptions = {
  executablePath: process.env.CHROME_BIN || undefined,
  args: process.env.PW_GPU
    ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] // macOS with a real GPU: far faster
    : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
};

export default defineConfig({
  testDir: 'tests',
  testMatch: /.*\.spec\.ts/,
  timeout: 180_000,
  expect: { timeout: 30_000 },
  retries: 0,
  workers: 1,
  reporter: [['list'], ['json', { outputFile: 'test-results/results.json' }]],
  use: { baseURL: 'http://127.0.0.1:4173', launchOptions, trace: 'off' },
  webServer: {
    command: 'npm run build && npm run preview',
    url: 'http://127.0.0.1:4173/walkthrough.html',
    reuseExistingServer: true,
    env: { VITE_CHAT_API_URL: '' }, // tests run against the built-in mock, whatever .env says
    timeout: 180_000,
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 } } },
    { name: 'tablet', use: { ...devices['iPad (gen 7)'], defaultBrowserType: 'chromium' as const, launchOptions, viewport: { width: 820, height: 1180 } } },
    { name: 'mobile', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium' as const, launchOptions } },
  ],
});
