import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'test/e2e',
  fullyParallel: true,
  // GitHubの機械は小さいので、1つずつ、時間に余裕を持って動かす
  workers: process.env.CI ? 1 : 5,
  timeout: process.env.CI ? 120_000 : 40_000,
  expect: { timeout: process.env.CI ? 20_000 : 6000 },
  reporter: [['line']],
  outputDir: 'test-results',
  use: { ...devices['iPhone 15 Pro'], browserName: 'webkit', locale: 'ja-JP', timezoneId: 'Asia/Tokyo', screenshot: 'off', actionTimeout: process.env.CI ? 25_000 : 8000 },
});
