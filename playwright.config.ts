import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'test/e2e',
  fullyParallel: true,
  workers: 5,
  timeout: 40_000,
  expect: { timeout: 6000 },
  reporter: [['line']],
  outputDir: 'test-results',
  use: { ...devices['iPhone 15 Pro'], browserName: 'webkit', locale: 'ja-JP', timezoneId: 'Asia/Tokyo', screenshot: 'off', actionTimeout: 8000 },
});
