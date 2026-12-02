import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';

const edgePath = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  workers: 1,
  use: {
    baseURL: process.env.RHINO_TEST_ORIGIN ?? 'http://127.0.0.1:5188',
    viewport: { width: 1440, height: 1000 },
    launchOptions: {
      executablePath:
        process.env.PLAYWRIGHT_EXECUTABLE_PATH ?? (existsSync(edgePath) ? edgePath : undefined),
      args: ['--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: process.env.RHINO_TEST_ORIGIN
    ? undefined
    : [
        {
          command: 'npm run dev:api',
          url: 'http://127.0.0.1:5190/api/health',
          reuseExistingServer: !process.env.CI,
          timeout: 30_000,
        },
        {
          command: 'node node_modules/vite/bin/vite.js --host 127.0.0.1',
          url: 'http://127.0.0.1:5188',
          reuseExistingServer: !process.env.CI,
          timeout: 30_000,
        },
      ],
});
