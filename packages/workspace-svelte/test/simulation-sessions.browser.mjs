import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
const { default: puppeteer } = await import(
  process.env.PUPPETEER_MODULE
    ? pathToFileURL(process.env.PUPPETEER_MODULE).href
    : 'puppeteer-core'
);
const browser = await puppeteer.launch({
  headless: true,
  executablePath: process.env.CHROME_BIN,
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
page.setDefaultTimeout(15000);
const click = async (label) => {
  const button = await page.waitForFunction(
    (label) =>
      [...document.querySelectorAll('button')].find(
        (node) =>
          !node.disabled &&
          node.offsetWidth &&
          node.textContent.trim() === label,
      ),
    {},
    label,
  );
  await button.click();
  await button.dispose();
};
const wait = (fn) => page.waitForFunction(fn);
const field = async (name, value) =>
  page.$eval(
    '[name="' + name + '"]',
    (node, value) => {
      node.value = value;
      node.dispatchEvent(new Event('input', { bubbles: true }));
    },
    value,
  );
const detail = async (label) =>
  page.locator('summary::-p-text(' + label + ')').click();
const ruleSource =
  'function onBar(bar, api){ if(!api.state().position) api.order("buy",2); }';
try {
  await page.goto(process.argv[2] ?? 'http://127.0.0.1:4311');
  await click('Scripts');
  await click('Add indicator');
  await page.locator('::-p-aria(Script[role="option"])').click();
  await page.waitForSelector('[name=Source]');
  await field('Name', 'Pinned two-unit rule');
  await field('Source', ruleSource);
  await click('Save script');
  await wait(() =>
    Object.values(localStorage).some((value) =>
      value.includes('Pinned two-unit rule'),
    ),
  );
  await click('Simulation');
  await click('Replay simulation');
  await detail('Mechanical rule');
  const draftId = await page.$eval(
    '[name="Saved script"]',
    (node) =>
      [...node.options].find((option) => option.text === 'Pinned two-unit rule')
        .value,
  );
  await page.select('[name="Saved script"]', draftId);
  await page.select('[name="Rule schedule"]', 'auto');
  await click('Save rule');
  await wait(() =>
    document
      .querySelector('[data-rule-name]')
      ?.textContent.includes('After each candle advance'),
  );
  await click('Scripts');
  await page.waitForSelector('[name=Source]');
  await field('Name', 'Edited separately');
  await field('Source', 'function onBar(bar,api){}');
  await click('Save script');
  await wait(() =>
    Object.values(localStorage).some((value) =>
      value.includes('Edited separately'),
    ),
  );
  await page.reload();
  await click('Simulation');
  await click('Replay simulation');
  await detail('Mechanical rule');
  assert.equal(
    await page.$eval('[name="Rule source"]', (n) => n.value),
    ruleSource,
  );
  assert.equal(
    await page.$eval('[name="Rule name"]', (n) => n.value),
    'Pinned two-unit rule',
  );
  assert.equal(
    await page.$eval('[name="Rule schedule"]', (n) => n.value),
    'auto',
  );
  await click('Advance candle');
  await wait(() => document.querySelector('[data-order-status=pending]'));
  assert.match(
    await page.$eval('[data-order-status=pending]', (n) => n.textContent),
    /buy 2/,
  );
  await click('Advance candle');
  await wait(() => document.querySelector('[data-fill-reason=entry]'));
  await detail('Execution receipts');
  await wait(() =>
    [...document.querySelectorAll('summary')].some((n) =>
      n.textContent.includes('Pinned rule · Pinned two-unit rule'),
    ),
  );
  await detail('End simulation');
  await click('Finish session');
  await click('Start new session');
  await wait(() =>
    document
      .querySelector('.sim-actions header')
      ?.innerText.includes('Session 2'),
  );
  assert.equal(
    await page.$$eval('[data-fill-reason]', (rows) => rows.length),
    0,
  );
  await page.select('[name="Simulation session"]', '1');
  await click('Open session');
  await wait(() => document.querySelector('[data-fill-reason=entry]'));
  assert.equal(
    await page.$$eval(
      'button',
      (rows) =>
        rows.filter(
          (n) => n.offsetWidth && n.textContent.trim() === 'Start new session',
        ).length,
    ),
    0,
  );
  await click('Paper simulation');
  await wait(() =>
    document.querySelector(
      '[data-simulation-mode=paper] [data-simulation-clock]',
    ),
  );
  assert.equal(
    await page.$$eval('[data-fill-reason]', (rows) => rows.length),
    0,
  );
  await page.reload();
  await click('Simulation');
  await click('Replay simulation');
  await wait(() =>
    document
      .querySelector('.sim-actions header')
      ?.innerText.includes('Session 2'),
  );
  assert.deepEqual(errors, []);
  console.log(
    'PASS: saved script pin, persistent automatic schedule, closed-bar rule and fill, pinned receipt, fresh session, read-only archive, independent paper and reload.',
  );
} catch (error) {
  console.error(
    await page.evaluate(() => document.body.innerText.slice(-3000)),
    errors,
  );
  throw error;
} finally {
  await browser.close();
}
