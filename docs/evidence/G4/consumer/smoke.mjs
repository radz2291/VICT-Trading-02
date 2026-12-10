import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { default: puppeteer } = await import(
  process.env.PUPPETEER_MODULE
    ? pathToFileURL(process.env.PUPPETEER_MODULE).href
    : 'puppeteer-core'
);
const url = process.argv[2] ?? 'http://127.0.0.1:4291';
const out = resolve(process.argv[3] ?? '.');
await mkdir(out, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_BIN,
  headless: true,
});
const page = await browser.newPage();
const errors = [],
  steps = [];
page.setDefaultTimeout(6500);
page.on('pageerror', (error) => errors.push(error.stack));

async function click(label, keyboard = false) {
  const button = await page.waitForFunction(
    (label) =>
      [...document.querySelectorAll('button')].find(
        (node) =>
          node.textContent.trim() === label &&
          node.offsetWidth &&
          !node.disabled,
      ),
    {},
    label,
  );
  if (keyboard) {
    await button.focus();
    await page.keyboard.press('Enter');
  } else await button.click();
  await button.dispose();
}
async function field(name, value) {
  const input = await page.waitForSelector('[name="' + name + '"]', {
    visible: true,
  });
  await input.click({ clickCount: 3 });
  await page.keyboard.press('Backspace');
  await page.keyboard.type(String(value));
}
const wait = (fn) => page.waitForFunction(fn);
const clock = () =>
  page.$eval('[data-simulation-clock]', (n) =>
    Number(n.dataset.simulationClock),
  );
const visible = async (selector) => (await page.$$(selector)).length;
async function advance(keyboard = false) {
  const before = await clock();
  await click('Advance candle', keyboard);
  await page.waitForFunction(
    (before) =>
      Number(
        document.querySelector('[data-simulation-clock]')?.dataset
          .simulationClock,
      ) > before,
    {},
    before,
  );
  const last = await page.$eval('[data-chart-last-bar]', (n) =>
    Number(n.dataset.chartLastBar),
  );
  assert(last + 900 <= (await clock()));
}
const detail = (name) => page.locator('summary::-p-text(' + name + ')').click();
async function account(mode) {
  await click(mode === 'paper' ? 'Paper simulation' : 'Replay simulation');
  await page.waitForSelector(
    '[data-simulation-mode="' + mode + '"] [data-simulation-clock]',
  );
}
const snap = (name) => page.screenshot({ path: join(out, name + '.png') });
try {
  await page.setViewport({ width: 1440, height: 900 });
  await page.goto(url);
  await click('Simulation');
  await account('replay');
  const start = await clock();
  await click('Decline opportunity');
  await wait(() => document.querySelector('[data-decision-kind="declined"]'));
  await advance();
  const opportunitySide = await page.$eval(
    '[data-opportunity-side]',
    (n) => n.dataset.opportunitySide,
  );
  const close = await page.$eval('.market-price', (n) =>
    Number(n.textContent.replaceAll(',', '')),
  );
  const sign = opportunitySide === 'buy' ? 1 : -1;
  await field('Stop price', (close - sign * 0.2).toFixed(2));
  await field('Target price', (close + sign * 0.2).toFixed(2));
  await click('Take opportunity');
  await wait(
    () =>
      document.querySelector('[data-order-status="pending"]') &&
      document.querySelector('[data-chart-levels="2"]'),
  );
  assert(await visible('[data-decision-kind="taken"]'));
  await page.evaluate(() => scrollTo(0, 0));
  await snap('replay-bracket');
  await advance(true);
  await wait(() => document.querySelector('[data-fill-reason="entry"]'));
  assert(
    await visible('[data-fill-reason]:not([data-fill-reason=entry])'),
    'Expected protective exit on generated next candle',
  );
  assert(
    Number(
      await page.$eval('[data-chart-markers]', (n) => n.dataset.chartMarkers),
    ) >= 3,
  );
  const fillReasons = await page.$$eval('[data-fill-reason]', (rows) =>
    rows.map((n) => n.dataset.fillReason),
  );
  steps.push({
    check:
      'Detector decline, detector take, two price lines, next-candle entry and protective exit',
    start,
    opportunitySide,
    fillReasons,
  });
  await field(
    'Observation',
    'Observed protective exit on the generated candle.',
  );
  await click('Save observation');
  await wait(() =>
    document
      .querySelector('[data-decision-kind=manual-note]')
      ?.innerText.includes('Observed protective exit'),
  );
  await advance();
  await detail('Expired opportunity');
  await click('Record missed opportunity');
  await wait(() => document.querySelector('[data-decision-kind=missed]'));
  const replayClock = await clock();
  const records = await visible('[data-decision-kind]');
  await account('paper');
  const paperStart = await clock();
  await wait(
    () =>
      Number(
        document.querySelector('[data-chart-view-end]')?.dataset.chartViewEnd,
      ) ===
      Number(
        document.querySelector('[data-chart-last-bar]')?.dataset.chartLastBar,
      ),
  );
  assert.equal(
    await page.$eval('.simulation-switch [aria-pressed=true]', (n) =>
      n.textContent.trim(),
    ),
    'Paper simulation',
  );
  assert.notEqual(replayClock, paperStart);
  assert.equal(await visible('[data-order-status]'), 0);
  assert.equal(await visible('[data-decision-kind]'), 0);
  await detail('Mechanical rule');
  await field('Rule inputs', '{"unit":1}');
  await click('Run mechanical rule');
  await wait(() =>
    document
      .querySelector('[data-order-status=pending]')
      ?.innerText.includes('Mechanical rule'),
  );
  await advance();
  await wait(() => document.querySelector('[data-fill-reason=entry]'));
  const paperClock = await clock();
  await page.evaluate(() => scrollTo(0, 0));
  await snap('paper-rule');
  steps.push({
    check:
      'Independent paper start and real QuickJS admission and next-candle fill',
    paperStart,
    paperClock,
  });
  await account('replay');
  assert.equal(await clock(), replayClock);
  assert.equal(await visible('[data-decision-kind]'), records);
  const saved = await page.evaluate(() => JSON.stringify(localStorage));
  await field('Quantity', '0');
  await click('Submit simulated order');
  await wait(() =>
    document
      .querySelector('.workspace-warning')
      ?.textContent.includes('positive quantity'),
  );
  assert.equal(await page.evaluate(() => JSON.stringify(localStorage)), saved);
  await page.reload();
  await click('Simulation');
  await account('replay');
  assert.equal(await clock(), replayClock);
  assert.equal(await visible('[data-decision-kind]'), records);
  await account('paper');
  assert.equal(await clock(), paperClock);
  assert.equal(await visible('[data-fill-reason=entry]'), 1);
  steps.push({
    check:
      'Invalid size preserves storage bytes; both accounts reopen at exact restored clocks',
    replayClock,
    records,
  });
  for (const width of [768, 375]) {
    await page.setViewport({ width, height: 812 });
    await advance(true);
    await page.evaluate(() => scrollTo(0, 0));
    await wait(() => document.documentElement.scrollWidth <= innerWidth);
    await snap('paper-' + width);
    steps.push({
      check: 'Keyboard candle advance and fitted page',
      width,
      clock: await clock(),
    });
  }
  // Damage only the paper seed in this disposable browser profile.
  const seedKey=await page.evaluate(()=>Object.keys(localStorage).find(key=>key.endsWith(':start') && decodeURIComponent(key).includes('paper')));
  assert(seedKey);
  await page.reload();
  await click('Simulation');
  await account('replay');
  await page.evaluate(key=>localStorage.setItem(key,'synthetic damaged seed'),seedKey);
  await click('Paper simulation');
  await wait(()=>document.querySelector('.simulation-desk .workspace-warning')?.textContent.trim());
  assert.equal(await page.$eval('.simulation-switch [aria-pressed=true]',n=>n.textContent.trim()),'Paper simulation');
  await account('replay');
  assert.equal(await clock(),replayClock);
  assert.equal(await visible('[data-decision-kind]'),records);
  assert.equal(await page.evaluate(key=>localStorage.getItem(key),seedKey),'synthetic damaged seed');
  steps.push({check:'Corrupt paper seed refused and preserved; healthy replay immediately reopened'});
  assert.deepEqual(errors, []);
  await writeFile(
    join(out, 'smoke.json'),
    JSON.stringify(
      { browser: await browser.version(), steps, pageErrors: errors },
      null,
      2,
    ) + '\n',
  );
  console.log(JSON.stringify(steps));
} catch (error) {
  console.error(
    await page.evaluate(() => document.body.innerText.slice(-8500)),
    errors,
  );
  throw error;
} finally {
  await browser.close();
}
