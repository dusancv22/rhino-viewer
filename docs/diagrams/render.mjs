// Renders architecture.html to docs/images/architecture-light.png and architecture-dark.png
// (800 CSS px wide at device scale factor 2, so 1600 px wide).
//
// Run from the repository root after `npm ci`:
//   node docs/diagrams/render.mjs
//
// Uses Microsoft Edge on Windows and Playwright's Chromium elsewhere, like the browser tests.
// Set PLAYWRIGHT_EXECUTABLE_PATH to use another Chromium browser.
import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const source = pathToFileURL(resolve(here, 'architecture.html')).href;
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH ?? (existsSync(edge) ? edge : undefined),
});
const page = await browser.newPage({ viewport: { width: 800, height: 600 }, deviceScaleFactor: 2 });
for (const theme of ['light', 'dark']) {
  await page.goto(`${source}?theme=${theme}`);
  await page.waitForSelector('body[data-ready="true"]');
  const output = resolve(here, `../images/architecture-${theme}.png`);
  await page.locator('#canvas').screenshot({ path: output });
  console.log(`Wrote ${output}`);
}
await browser.close();
