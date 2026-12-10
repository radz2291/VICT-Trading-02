import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { default: puppeteer } = await import(
  process.env.PUPPETEER_MODULE ? pathToFileURL(process.env.PUPPETEER_MODULE).href : 'puppeteer-core'
);
const url = process.argv[2];
assert(url, 'Supply the installed app URL');
const output = resolve(process.argv[3] ?? '.');
await mkdir(output, { recursive: true });
const browser = await puppeteer.launch({ headless: true, executablePath: process.env.CHROME_BIN });
const context = await browser.createBrowserContext();
const page = await context.newPage();
const errors = [];
const steps = [];
page.on('pageerror', error => errors.push(error.message));
await page.setViewport({ width: 1440, height: 900 });
page.setDefaultTimeout(8000);

const selector = '[data-chart-view-start]:not([hidden] *)';
const wait = async (test, ...args) => (await page.waitForFunction(test, {}, ...args)).dispose();
const button = label => page.locator('::-p-aria(' + label + '[role="button"])');
const click = label => button(label).click();
const select = async (group, name) => {
  await page.locator('[aria-label="' + group + '"] [data-select-trigger]').click();
  await page.locator('::-p-aria(' + name + '[role="option"])').click();
};
const range = (p = page) => p.$eval(selector, element => [
  Number(element.dataset.chartViewStart), Number(element.dataset.chartViewEnd),
]);
const levelCount = (count) => wait(count => Number(
  document.querySelector('[data-chart-levels]:not([hidden] *)')?.dataset.chartLevels
) === count, count);
const field = async (name, value) => {
  const el = await page.waitForSelector('[name="' + name + '"]:not([hidden] *)', { visible: true });
  await el.evaluate((node, value) => {
    node.value = value;
    node.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
};
const text = () => page.evaluate(() => document.body.innerText);
const hoverCandle = async () => {
  const box = await (await page.$(selector + ' canvas')).boundingBox();
  const point = { x: box.x + box.width * 0.35, y: box.y + box.height * 0.45 };
  await page.mouse.move(point.x, point.y);
  await wait(() => document.querySelector('output[aria-label="Chart readout"]:not([hidden] *)')?.innerText.includes(' · O '));
  const label = await page.$eval('output[aria-label="Chart readout"]:not([hidden] *)', el => el.innerText.split(' · O ')[0]);
  return { ...point, label };
};

try {
  await page.goto(url);
  await page.waitForSelector(selector);
  await wait(() => Object.keys(localStorage).some(key => key.endsWith(':view-v1')));
  const original = await range();
  const point = await hoverCandle();
  await page.mouse.wheel({ deltaX: -380 });
  await wait((selector, start) => Number(document.querySelector(selector)?.dataset.chartViewStart) !== start, selector, original[0]);
  const panned = await range();
  await wait((start) => Object.entries(localStorage).some(([key, value]) => key.endsWith(':view-v1') && value.includes(String(start))), panned[0]);
  await page.reload();
  await page.waitForSelector(selector);
  assert.deepEqual(await range(), panned);
  steps.push('Panned chart viewport restored after reload');
  await click('1h');
  await wait(() => document.querySelector('.trading-workspace:not([hidden] *)')?.dataset.timeframe === '1h');
  await click('15m');
  await wait((selector, start) => Number(document.querySelector(selector)?.dataset.chartViewStart) === start, selector, panned[0]);
  steps.push('Viewport isolated by timeframe');

  await click('View settings');
  await select('Theme', 'Dark');
  await select('Panel position', 'Below the chart');
  await wait(() => document.querySelector('.trading-workspace.theme-dark.below'));
  await click('Get chart link');
  const link = await page.locator('.chart-url').map(element => element.value).wait();
  const linkPayload = JSON.parse(new URLSearchParams(new URL(link).hash.slice(1)).get('chart'));
  const anotherContext = await browser.createBrowserContext();
  try {
    const linked = await anotherContext.newPage();
    await linked.setViewport({ width: 1440, height: 900 });
    await linked.goto(link);
    await linked.waitForFunction((selector, from, to) => {
      const frame = document.querySelector(selector);
      return Number(frame?.dataset.chartViewStart) === from && Number(frame?.dataset.chartViewEnd) === to;
    }, {}, selector, linkPayload.range.from, linkPayload.range.to);
    assert.equal(await linked.$eval('.market-name', el=>el.innerText.includes('15m')), true);
  } finally {
    await anotherContext.close();
  }
  steps.push('Chart link restores exact chart range in a clean browser profile');
  await click('Comparison workspace');
  await wait(() => document.querySelector('.trading-workspace:not([hidden] *) .market-name')?.innerText.includes('Euro'));
  await click('Add level');
  await levelCount(1);
  await click('Primary workspace');
  await levelCount(0);
  assert(await page.$('.trading-workspace.theme-dark.below:not([hidden] *)'));
  await page.reload();
  await page.waitForSelector('.trading-workspace.theme-dark.below');
  steps.push('Two workspace mounts keep drawings and settings independent');

  await click('Replay');
  await click('Pick a candle');
  const picked = await hoverCandle();
  await page.mouse.click(picked.x, picked.y);
  await wait(label => [...document.querySelectorAll('[aria-label="Replay tools"] [role="status"]')].some(el=>el.innerText.includes(label)), picked.label);
  await levelCount(0);
  await page.screenshot({ path: join(output, 'replay-candle-picked.png') });
  await click('Start replay');
  const open = Date.parse(picked.label.replace(' ', 'T').replace(' UTC', 'Z')) / 1000;
  await wait((open) => {
    const canvasHost = document.querySelector('[data-chart-last-bar]');
    const footer = document.querySelector('.chart-footer');
    const close = Date.parse(footer?.querySelector('time').innerText.replace(' ', 'T').replace(' UTC', 'Z')) / 1000;
    return Number(canvasHost?.dataset.chartLastBar) === open && close === open + 900 &&
      footer?.innerText.includes('Blind replay');
  }, open);
  steps.push('Clicking a candle selects replay at its close without creating a drawing');

  await click('Drawings');
  const levelPoint = await hoverCandle();
  await page.mouse.click(levelPoint.x, levelPoint.y);
  await levelCount(1);
  const price = await page.locator('[name=Price]').map(el=>el.value).wait();
  await page.mouse.move(levelPoint.x, levelPoint.y);
  await page.mouse.down();
  await page.mouse.move(levelPoint.x, levelPoint.y-24, { steps: 8 });
  await page.mouse.up();
  await wait(price => document.querySelector('[name=Price]')?.value && document.querySelector('[name=Price]').value !== price, price);
  await field('Note', 'Replay test level');
  await click('Save level');
  await wait(() => Object.values(localStorage).some(value => value.includes('Replay test level')));
  await click('Undo');
  await wait(() => document.querySelector('[name=Note]')?.value === '');
  await click('Redo');
  await wait(() => document.querySelector('[name=Note]')?.value === 'Replay test level');
  await page.reload();
  await levelCount(1);
  await click('Drawings');
  await click('Undo');
  await page.locator('[aria-label="Drawings tools"] [data-select-trigger]').click();
  await page.locator('[role="option"]').click();
  await wait(() => document.querySelector('[name=Note]')?.value === '');
  await click('Replay');
  await click('Return to current');
  await levelCount(0);
  steps.push('Replay drawing edits and undo/redo survive reload and stay out of current market');

  await page.setViewport({ width: 375, height: 812 });
  await select('Candle date', '8 Jan 2026');
  await select('Candle time', '12:00 UTC');
  await wait(() => document.querySelector('[aria-label="Replay tools"]')?.innerText.includes('Selected candle · 2026-01-08 12:00 UTC'));
  await click('Start replay');
  await wait(() => document.querySelector('.chart-footer')?.innerText.includes('2026-01-08 12:15 UTC'));
  await wait(() => document.documentElement.scrollWidth <= innerWidth);
  await page.screenshot({ path: join(output, 'replay-375.png') });
  steps.push('Date and time selects start replay at narrow width with no timestamp typing');
  assert.deepEqual(errors, []);
  const result = { browser: await browser.version(), steps, errors };
  await writeFile(join(output, 'chart-browser.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result));
} catch (error) {
  console.error({ steps, errors, body: await text() });
  throw error;
} finally {
  await browser.close();
}
