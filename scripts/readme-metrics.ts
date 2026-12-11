// README pictures of the private metrics view, from the emulated figures (invented hosts under
// .example; never the real ones). `bun run scripts/readme-metrics.ts <port>` with the dev server running.
import { chromium } from 'playwright';
import { mkdirSync, statSync } from 'node:fs';

const port = process.argv[2] ?? '5180';
const out = 'docs/readme';
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
// The glass frozen at its resting pose, so the pictures are the same on every run.
await page.goto(`http://127.0.0.1:${port}/metrics?demo=1&still=1`);
await page.waitForFunction('window.__glass && window.__glass.ready === true', undefined, { timeout: 20000 });
await page.getByTestId('trend-day').first().waitFor();
await page.waitForTimeout(600);

const save = async (name: string): Promise<void> => {
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log(`${out}/${name}.png ${Math.round(statSync(`${out}/${name}.png`).size / 1000)} kB`);
};

// 1. The glass, the head of the view.
await save('metrics-glass');

// 2. A click on a host (the largest node: exposed, scanned that day) opens what its latest scan found.
const nodes = (await page.evaluate('window.__glass.nodes()')) as { x: number; y: number; r: number }[];
const largest = [...nodes].sort((a, b) => b.r - a.r)[0];
await page.mouse.click(largest.x, largest.y);
await page.waitForTimeout(500);
await save('metrics-host');
await page.keyboard.press('Escape');

// 3. The view under it: counts, readiness over time, visits.
await page.mouse.move(640, 790);
await page.evaluate(`window.scrollTo(0, document.querySelector('.metrics h1').getBoundingClientRect().top + window.scrollY - 24)`);
await page.waitForTimeout(700);
await save('metrics-counts');

await browser.close();
