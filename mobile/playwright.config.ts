import { defineConfig, devices } from "@playwright/test";

// Tests run against the production build served by `vite preview` (the dev server would hide chunk loading).
export default defineConfig({
  testDir: "tests",
  timeout: 150_000,
  workers: 2,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:4173",
    trace: "retain-on-failure",
    launchOptions: { args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] },
  },
  projects: [
    // Chromium with phone viewports (WebKit is not installed here; iOS-specific checks are listed as unverified).
    { name: "iphone-390", use: { ...devices["Pixel 5"], browserName: "chromium", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 } },
    { name: "android-360", use: { ...devices["Pixel 5"], browserName: "chromium", viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 } },
    { name: "iphone-430", use: { ...devices["Pixel 5"], browserName: "chromium", viewport: { width: 430, height: 932 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 } },
  ],
  webServer: {
    command: "npx vite build && npx vite preview --host 127.0.0.1 --port 4173 --strictPort",
    url: "http://127.0.0.1:4173/",
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
