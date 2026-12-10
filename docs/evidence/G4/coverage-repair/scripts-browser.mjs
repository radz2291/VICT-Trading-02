import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { default: puppeteer } = await import(
  process.env.PUPPETEER_MODULE ? pathToFileURL(process.env.PUPPETEER_MODULE).href : 'puppeteer-core'
);
const url = process.argv[2];
assert(url, 'Supply the installed app URL');
const out = resolve(process.argv[3] ?? '.');
await mkdir(out, { recursive: true });
const browser = await puppeteer.launch({ headless: true, executablePath: process.env.CHROME_BIN });
const page = await browser.newPage();
const steps = [];
const errors = [];
page.on('pageerror', error => errors.push(error.message));
await page.setViewport({ width: 1440, height: 900 });
page.setDefaultTimeout(10000);
const wait = async (test, ...args) => (await page.waitForFunction(test, {}, ...args)).dispose();
const click = label => page.locator('::-p-aria(' + label + '[role="button"])').click();
const add = async (label) => {
  await click('Add indicator');
  await page.locator('::-p-aria(' + label + '[role="option"])').click();
};
const field = async (name, value) => {
  const element = await page.waitForSelector('[name="' + name + '"]', { visible: true });
  await element.evaluate((node, value) => {
    node.value = value;
    node.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
};
const markers = count => wait(count => Number(document.querySelector('[data-chart-markers]')?.dataset.chartMarkers) === count, count);
const canvasCount = () => page.$$eval('.chart-region canvas', canvases => canvases.length);
try {
  await page.goto(url);
  await page.waitForSelector('.chart-region canvas');
  const candlesOnly = await canvasCount();
  await click('Scripts');
  await add('RSI');
  await click('Run backtest');
  await wait(count => document.querySelectorAll('.chart-region canvas').length > count, candlesOnly);
  const withPane = await canvasCount();
  await page.reload();
  await wait(count => document.querySelectorAll('.chart-region canvas').length === count, withPane);
  steps.push('Saved RSI plot redraws after reload');

  await click('Scripts');
  await add('Script');
  await field('Name', 'Signal-only test');
  await field('Bars', '4');
  await field('Source', "let i=0; function onBar(bar,api){ i++; api.plotSignal('first',i===1); if(i===4)api.order('buy',1); }");
  await click('Run backtest');
  await markers(1);
  await wait(() => document.querySelector('.script-run-details')?.innerText.includes('Range ended before the next fill'));
  await wait(() => document.querySelector('svg[aria-label="Simulated equity over 4 bars"] path')?.getAttribute('d')?.length > 10);
  await page.locator('.script-run-details summary').click();
  await field('equity-bar', '1');
  await wait(() => document.querySelector('[name="equity-bar"]')?.value === '1' &&
    document.querySelector('.script-run-details [aria-live="polite"]')?.innerText.includes('Equity'));
  await page.screenshot({ path: join(out, 'script-signals-equity.png'), fullPage: true });
  steps.push('Signal-only run places a candle marker and displays per-bar equity and an unfilled order');
  await page.reload();
  await markers(1);
  await click('1h');
  await markers(0);
  await click('15m');
  await markers(1);
  await click('Replay');
  await click('Start replay');
  await wait(() => document.querySelector('.chart-footer')?.innerText.includes('Blind replay'));
  await markers(0);
  await click('Scripts');
  assert(!await page.$('.result-summary'));
  steps.push('Saved markers recover on the matching chart and stay out of another timeframe or earlier replay');
  assert.deepEqual(errors, []);
  const result = { browser: await browser.version(), steps, errors };
  await writeFile(join(out, 'scripts-browser.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result));
} catch (error) {
  console.error({ steps, errors, body: await page.evaluate(() => document.body.innerText) });
  throw error;
} finally {
  await browser.close();
}
