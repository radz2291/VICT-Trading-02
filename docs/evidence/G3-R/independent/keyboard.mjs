import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const {default: puppeteer} = await import(pathToFileURL(process.env.PUPPETEER_MODULE));
const browser = await puppeteer.launch({headless: true, executablePath: process.env.CHROME_BIN});
const output = resolve(process.argv[3] ?? '.');
const receipt = { checks: [], errors: [] };
await mkdir(output, {recursive: true});

try {
  const page = await browser.newPage();
  page.on('pageerror', e => receipt.errors.push(e.message));
  page.setDefaultTimeout(9000);
  const wait = (fn, ...args) => page.waitForFunction(fn, {timeout: 9000}, ...args);
  const target = async (label) => {
    const element = await wait(label => [...document.querySelectorAll('button')].find(b => b.offsetWidth && b.textContent.trim() === label), label);
    return element.asElement();
  };
  const keyboard = async (label) => {
    const element = await target(label);
    await element.focus();
    assert(await element.evaluate(el => el === document.activeElement));
    await page.keyboard.press('Enter');
    await element.dispose();
  };
  const pointer = async (label) => {
    const element = await target(label);
    await element.click();
    await element.dispose();
  };
  const field = async (name, value) => {
    const element = await page.$('[name="' + name + '"]');
    assert(element, 'Missing field ' + name);
    await element.focus();
    await page.keyboard.down('Control');
    await page.keyboard.press('a');
    await page.keyboard.up('Control');
    await page.keyboard.type(value);
  };
  const shown = (selector, pattern) => wait((selector, source) => new RegExp(source).test(document.querySelector(selector)?.innerText ?? ''), selector, pattern.source);
  const data = async (part) => page.evaluate(part => Object.fromEntries(Object.entries(localStorage).filter(([key]) => key.includes(part)).sort()), part);
  const byteChange = async (part, before) => wait((part, before) => JSON.stringify(Object.fromEntries(Object.entries(localStorage).filter(([key]) => key.includes(part)).sort())) !== JSON.stringify(before), part, before);
  const namespace = 'vict.trading.workspace.v1';
  await page.setViewport({width: 1440, height: 900});
  await page.goto(process.argv[2]);
  await shown('.market-price', /\d+\.\d{2}/);
  await keyboard('4h');
  await shown('.market-name', /4h/);
  await keyboard('15m');
  await shown('.market-name', /15m/);
  const layout = await page.$eval('.chart-region canvas', canvas => canvas.getBoundingClientRect().toJSON());
  await page.mouse.move(layout.left + layout.width * .68, layout.top + layout.height * .42);
  await shown('output[aria-label="Chart readout"]', /UTC.* O \d+\.\d{2}/);
  const before = await data(namespace);
  await page.mouse.click(layout.left + layout.width * .68, layout.top + layout.height * .42);
  await byteChange(namespace, before);
  await keyboard('Drawings');
  await field('Note', 'Independent pointer level');
  await keyboard('Save level');
  await wait(() => Object.values(localStorage).some(bytes => bytes.includes('Independent pointer level')));
  const saved = await data(namespace);
  await page.reload();
  await keyboard('Drawings');
  assert.deepEqual(await data(namespace), saved);
  await shown('.workspace-panel', /Price levels/);
  assert(JSON.stringify(saved).includes('Independent pointer level'));
  receipt.checks.push('W1 keyboard timeframes, real crosshair UTC/precision, pointer drawing, note, reload bytes');
  await keyboard('Close panel');
  await keyboard('XAUUSD');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await shown('.market-name', /Euro/);
  await shown('.market-price', /\d+\.\d{5}/);
  receipt.checks.push('Keyboard market selector and second instrument five-place formatting');
  await pointer('Replay');
  await field('Start time (UTC)', '2026-01-08 12:00');
  await keyboard('Start replay');
  await shown('.chart-footer', /Blind replay/);
  await shown('.chart-footer time', /2026-01-08 12:00 UTC/);
  await keyboard('1h');
  await shown('.market-name', /1h/);
  await keyboard('Step');
  await shown('.chart-footer time', /2026-01-08 13:00 UTC/);
  const replayBeforeReload = await data(namespace);
  await page.reload();
  await shown('.chart-footer time', /2026-01-08 13:00 UTC/);
  await shown('.chart-footer', /Blind replay/);
  assert.deepEqual(await data(namespace), replayBeforeReload);
  receipt.checks.push('W3 explicit historical start, keyboard timeframe and step, exact restore on reload');
  await keyboard('Replay');
  await keyboard('Return to current');
  await shown('.chart-footer', /Current fixture/);
  await keyboard('Close panel');
  await keyboard('Scripts');
  await keyboard('Add indicator');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await wait(() => document.querySelector('[name=Source]')?.value?.length > 0);
  await field('Name', 'Independent keyboard draft');
  await page.keyboard.press('Escape');
  await wait(() => !document.querySelector('.workspace-panel'));
  await wait(() => Object.values(localStorage).some(bytes => bytes.includes('Independent keyboard draft')));
  await keyboard('Scripts');
  await wait(() => document.querySelector('[name=Name]')?.value === 'Independent keyboard draft');
  await keyboard('Run backtest');
  await shown('.result-summary', /succeeded/);
  receipt.checks.push('W2/W5 keyboard indicator selection, draft Escape-save, reopen and bounded run');
  const canvasCount = await page.$$eval('.chart-region canvas', elements => elements.length);
  await field('Source', "function onBar(bar, api) { api.plot('rsi14', bar.close); }");
  await keyboard('Run backtest');
  await wait(count => document.querySelectorAll('.chart-region canvas').length > count, canvasCount);
  await keyboard('Close panel');
  await keyboard('Replay');
  await field('Start time (UTC)', '2026-01-08 12:00');
  await keyboard('Start replay');
  await shown('.chart-footer', /Blind replay/);
  await wait(count => document.querySelectorAll('.chart-region canvas').length === count, canvasCount);
  await keyboard('Scripts');
  assert.equal(await page.$('.result-summary'), null);
  receipt.checks.push('Script plot added canvas subpane; replay removed the plot and hid the current run');
  await keyboard('Replay');
  await keyboard('Return to current');
  await shown('.chart-footer', /Current fixture/);
  await keyboard('Scripts');
  for (const width of [768, 375]) {
    await page.setViewport({width, height: 860});
    await shown('.chart-footer', /Current fixture/);
    const geometry = await page.evaluate(() => ({
      width: innerWidth,
      content: document.documentElement.scrollWidth,
      chart: document.querySelector('.chart-region').getBoundingClientRect().toJSON(),
      tools: document.querySelector('.workspace-panel').getBoundingClientRect().toJSON()
    }));
    assert(geometry.content <= width);
    assert(geometry.chart.height > 150);
    assert(geometry.tools.top > geometry.chart.top);
    await page.screenshot({path: join(output, 'keyboard-' + width + '.png')});
    receipt.checks.push(width + ' px chart visible before script controls');
  }
  assert.deepEqual(receipt.errors, []);
} catch (error) {
  receipt.failure = error.stack;
  process.exitCode = 1;
} finally {
  const page = (await browser.pages()).at(-1);
  if (receipt.failure && page) {
    receipt.onFailure = await page.evaluate(() => ({
      visibleText: document.body.innerText.slice(0, 800),
      active: document.activeElement?.outerHTML.slice(0, 250),
    }));
    await page.screenshot({path: join(output, 'keyboard-failure.png')});
  }
  await writeFile(join(output, 'keyboard.json'), JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify(receipt, null, 2));
  await browser.close();
}
