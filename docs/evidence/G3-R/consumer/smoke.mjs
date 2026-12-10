import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve, join } from 'node:path';
const { default: puppeteer } = await import(
  process.env.PUPPETEER_MODULE
    ? pathToFileURL(process.env.PUPPETEER_MODULE).href
    : 'puppeteer-core'
);
const url = process.argv[2] || 'http://127.0.0.1:4279';
const out = resolve(process.argv[3] || '.');
await mkdir(out, { recursive: true });
const browser = await puppeteer.launch({
  headless: true,
  executablePath: process.env.CHROME_BIN,
});
const page = await browser.newPage();
const errors = [],
  steps = [];
page.on('pageerror', (e) => errors.push(e.message));
const text = () => page.evaluate(() => document.body?.innerText ?? '');
const savedWorkspace = () => page.evaluate(() =>
  Object.fromEntries(Object.entries(localStorage).filter(([key]) => !key.endsWith(':view-v1')))
);
const click = async (label) => {
  const button = await page.waitForFunction(
    (label) =>
      [...document.querySelectorAll('button')].find(
        (b) => b.getBoundingClientRect().width && b.innerText.trim() === label,
      ),
    { timeout: 6500 },
    label,
  );
  await button.click();
  await button.dispose();
};
const wait = async (predicate) =>
  page.waitForFunction(predicate, { timeout: 8000 });
const status = async (condition, step) => {
  await wait(condition);
  steps.push(step);
};
const option = async (trigger, label) => {
  await click(trigger);
  await page
    .locator('::-p-aria(' + label + '[role="option"])')
    .setTimeout(5000)
    .click();
};
const field = async (name, value) => {
  const e = await page.$('[name="' + name + '"]');
  assert(e, 'Field ' + name + ' is missing');
  await e.evaluate((node, value) => {
    node.value = value;
    node.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
};
try {
  await page.setViewport({ width: 1440, height: 900 });
  await page.goto(url);
  await status(
    () =>
      document.querySelector('canvas') &&
      document.querySelector('.market-price')?.innerText !== '—',
    'First chart',
  );
  await page.screenshot({ path: join(out, 'chart-desktop.png') });
  await option('XAUUSD', 'EURUSD');
  await status(
    () => document.querySelector('.market-name').innerText.includes('Euro'),
    'Switch instrument',
  );
  await click('1h');
  await status(
    () => document.querySelector('.market-name').innerText.includes('1h'),
    'Switch timeframe',
  );
  await status(
    () =>
      [...document.querySelectorAll('[aria-pressed=true]')].some(
        (b) => b.innerText === '1h',
      ),
    'Pressed timeframe follows chart',
  );
  await click('Add level');
  await click('Drawings');
  await status(() => document.querySelector('[name=Price]'), 'Add level');
  await field('Note', 'Desk level');
  await click('Save level');
  await status(
    () => Object.values(localStorage).some((v) => v.includes('Desk level')),
    'Save drawing note',
  );
  const savedBytes=await savedWorkspace();
  await field('Price','invalid');
  await click('Save level');
  await status(()=>document.querySelector('.workspace-warning')?.innerText.includes('Enter a valid price'),'Invalid drawing price refused');
  assert.deepEqual(await savedWorkspace(),savedBytes);
  await page.reload();
  await click('Drawings');
  await status(
    () =>
      document.querySelector('.market-name').innerText.includes('Euro') &&
      Object.values(localStorage).some((v) => v.includes('Desk level')),
    'Restore market and drawing',
  );
  await click('Close panel');
  await click('Replay');
  const advancedReplayTime = await page.$('aside[aria-label="Replay tools"] details summary');
  if (advancedReplayTime) await advancedReplayTime.click();
  await field('Start time (UTC)', '2026-01-08 12:00');
  await click('Start replay');
  await status(
    () =>
      document
        .querySelector('.chart-footer')
        ?.innerText.includes('Blind replay'),
    'Start replay',
  );
  const before = await page.$eval('.chart-footer time', (n) => n.innerText);
  await click('Step');
  await page.waitForFunction(
    (before) =>
      document.querySelector('.chart-footer time').innerText !== before,
    {},
    before,
  );
  steps.push('Step clock');
  await click('Play');
  await page.waitForFunction(
    (before) =>
      document.querySelector('.chart-footer time').innerText !== before,
    {},
    await page.$eval('.chart-footer time', (n) => n.innerText),
  );
  await click('Pause');
  steps.push('Play and pause replay');
  await click('Return to current');
  await click('Close panel');
  await click('Scripts');
  await option('Add indicator', 'SMA');
  await status(
    () => document.querySelector('[name=Source]')?.value?.length > 0,
    'Open indicator',
  );
  await field('Name', 'Desk SMA');
  await click('Save script');
  await status(
    () => Object.values(localStorage).some((v) => v.includes('Desk SMA')),
    'Save script draft',
  );
  await click('Run backtest');
  await status(
    () =>
      document
        .querySelector('.result-summary')
        ?.innerText.includes('succeeded'),
    'Run deterministic SMA',
  );
  await field(
    'Source',
    "let i=0; function onBar(bar,api){ i++; api.plot('close',bar.close); api.plotSignal('entry',i===2); if(i===2)api.order('buy',api.input('size',1)); }",
  );
  await field('Name', 'Fixture signals');
  await click('Close panel');
  await status(
    () =>
      !document.querySelector('.workspace-panel') &&
      Object.values(localStorage).some((v) => v.includes('Fixture signals')),
    'Hide editor saves dirty draft',
  );
  await click('Scripts');
  await status(
    () => document.querySelector('[name=Source]')?.value.includes('plotSignal'),
    'Reopen edited source',
  );
  await field('Inputs', '{"size":1}');
  await click('Run backtest');
  await status(
    () =>
      document
        .querySelector('.result-summary')
        ?.innerText.includes('Fixture signals') &&
      document.body.innerText.includes('Simulated fills (1)'),
    'Inspect simulated fills',
  );
  await field('Inputs', '{"size":2}');
  await click('Run backtest');
  await status(
    () =>
      Array.from(document.querySelectorAll('.compare-rows dd')).some((n) =>
        n.textContent.includes('"size":2'),
      ),
    'Second run records changed input',
  );
  await click('Compare with…');
  await page.locator('[role=option]').setTimeout(5000).click();
  await status(
    () => document.body.innerText.includes('Run comparison'),
    'Compare saved runs',
  );
  await page.screenshot({ path: join(out, 'scripts-desktop.png') });
  for (const width of [768, 375]) {
    await page.setViewport({ width, height: 812 });
    // Chart autosizing is delivered by ResizeObserver on the next layout pass.
    await wait(() => document.documentElement.scrollWidth <= innerWidth);
    await click('Close panel');
    await click('Scripts');
    await wait(() => !!document.querySelector('[name=Source]'));
    assert(
      await page.evaluate(
        () =>
          document.querySelector('.chart-region').getBoundingClientRect()
            .bottom <=
          document.querySelector('.workspace-panel').getBoundingClientRect()
            .top,
      ),
      'Chart must precede mobile panel',
    );
    await page.screenshot({ path: join(out, 'scripts-' + width + '.png') });
    steps.push('Scripts and chart at ' + width + ' px');
  }
  assert.deepEqual(errors, []);
  await writeFile(
    join(out, 'smoke.json'),
    JSON.stringify(
      { browser: await browser.version(), steps, errors },
      null,
      2,
    ) + '\n',
  );
  console.log(JSON.stringify({ steps, errors }));
} catch (error) {
  console.error(JSON.stringify({ steps, errors, body: await text() }, null, 2));
  throw error;
} finally {
  await browser.close();
}
