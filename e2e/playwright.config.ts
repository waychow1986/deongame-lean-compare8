import { defineConfig } from '@playwright/test';

const baseURL = process.env.AIDH_SERVICE_WEB_URL;
if (!baseURL) {
  throw new Error('缺少环境变量 AIDH_SERVICE_WEB_URL（被测服务地址）；本地自测请先启动服务并设置为 http://localhost:8080');
}

export default defineConfig({
  testDir: '.',
  testMatch: /.*\.spec\.ts$/,
  workers: 2,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  forbidOnly: true,
  use: {
    baseURL,
    locale: 'zh-CN',
    viewport: { width: 1366, height: 900 },
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    ignoreHTTPSErrors: false,
    trace: 'off',
    screenshot: 'only-on-failure',
  },
  outputDir: '../test-results',
});
