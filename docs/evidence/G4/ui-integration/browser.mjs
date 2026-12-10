import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { default: puppeteer } = await import(
  process.env.PUPPETEER_MODULE
    ? pathToFileURL(process.env.PUPPETEER_MODULE).href
    : 'puppeteer-core'
);
const url = process.argv[2];
assert(url, 'Usage: node browser.mjs <local preview URL> <output directory>');
const out = resolve(process.argv[3] || '.');
await mkdir(out, { recursive: true });
const browser = await puppeteer.launch({
  headless: true,
  executablePath: process.env.CHROME_BIN,
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
page.setDefaultTimeout(8000);

async function activate(name, keyboard = false) {
  const button = await page.waitForFunction(
    (name) =>
      Array.from(document.querySelectorAll('button')).find(
        (candidate) =>
          candidate.getBoundingClientRect().width &&
          !candidate.disabled &&
          (
            candidate.getAttribute('aria-label') || candidate.innerText
          ).trim() === name
      ),
    {},
    name
  );
  try {
    if (keyboard) {
      await button.evaluate((element) => element.focus());
      await page.keyboard.press('Enter');
    } else {
      await button.click();
    }
  } finally {
    await button.dispose();
  }
}

async function field(name, value) {
  const field = await page.waitForFunction(
    (name) => {
      const label = Array.from(document.querySelectorAll('label')).find(
        (label) => label.innerText.trim() === name
      );
      return label?.control || document.querySelector('[name="' + name + '"]');
    },
    {},
    name
  );
  try {
    await field.evaluate((element, value) => {
      element.value = value;
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
    }, value);
  } finally {
    await field.dispose();
  }
}

function entries(mode) {
  return Object.keys(localStorage).flatMap((key) => {
    const raw = localStorage.getItem(key);
    try {
      const ledger = JSON.parse(raw)?.ledger;
      return ledger?.state?.scope?.mode === mode ? [{ key, raw, ledger }] : [];
    } catch {
      return [];
    }
  });
}

async function saved(mode) {
  return page.evaluate(entries, mode);
}

async function committed(mode, match) {
  await page
    .waitForFunction(
      (mode, match) => {
        const pertinent = Object.keys(localStorage)
          .map((key) => {
            try {
              return JSON.parse(localStorage.getItem(key))?.ledger;
            } catch {
              return null;
            }
          })
          .filter((ledger) => ledger?.state?.scope?.mode === mode);
        return pertinent.some((ledger) => {
          const { state, commits } = ledger;
          if (match.fills !== undefined && state.fills.length !== match.fills)
            return false;
          if (
            match.advanceAfter !== undefined &&
            state.asOf <= match.advanceAfter
          )
            return false;
          if (
            match.decision &&
            !commits.some((row) => row.decision?.kind === match.decision)
          )
            return false;
          if (
            match.order &&
            !state.orders.some((order) => order.status === match.order)
          )
            return false;
          return true;
        });
      },
      {},
      mode,
      match
    )
    .catch(async (error) => {
      const observed = await saved(mode);
      throw new Error(
        'Could not observe ' +
          mode +
          ' commit: ' +
          JSON.stringify(match) +
          ' (' +
          observed.length +
          ' ledgers)',
        { cause: error }
      );
    });
  const ledgers = await saved(mode);
  assert.equal(
    ledgers.length,
    1,
    'One active ledger is expected per test mode'
  );
  return ledgers[0];
}

async function inMode(mode) {
  await page.waitForFunction(
    (mode) =>
      document.querySelector('[data-simulation-mode="' + mode + '"]') &&
      document.querySelector('[data-simulation-clock]'),
    {},
    mode
  );
}
const clockText = () =>
  page.$eval('[data-simulation-clock]', (element) => element.innerText.trim());

async function assertCappedChart(clock) {
  await page.waitForFunction(
    (clock) => {
      const chart = document.querySelector(
        '.simulation-desk [data-chart-last-bar]'
      );
      return chart && Number(chart.dataset.chartLastBar) + 900 === clock;
    },
    {},
    clock
  );
}

try {
  await page.setViewport({ width: 1380, height: 900 });
  await page.evaluateOnNewDocument(() => {
    // Keep the prepared intent and interrupt just one final paper commit.
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (window.proofInterruptPaper && value.startsWith('{"digest":')) {
        const envelope = JSON.parse(value);
        if (
          envelope?.ledger?.state?.scope?.mode === 'paper' &&
          envelope.ledger.pending === null &&
          envelope.ledger.state.fills.length > 0
        ) {
          window.proofInterruptPaper = false;
          throw new Error('Fixture interrupted the final journal write');
        }
      }
      return write.call(this, key, value);
    };
  });
  await page.goto(url);
  await page.waitForSelector('canvas');
  await activate('Simulation');
  await activate('Replay simulation');
  await inMode('replay');
  assert((await clockText()).length > 0);

  await activate('Decline opportunity');
  let snapshot = await committed('replay', { fills: 0, decision: 'declined' });
  assert.equal(snapshot.ledger.state.orders.length, 0);
  const declined = snapshot.ledger.commits.find(
    ({ decision }) => decision?.kind === 'declined'
  ).decision;
  assert(declined.opportunity.detector.id);
  assert(
    declined.context.bars.every(
      (bar) => bar.time + 900 <= declined.context.asOf
    )
  );

  await field('Quantity', '0');
  await activate('Submit simulated order');
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll('[role=alert]')).some((alert) =>
      /quantity|size|positive|invalid/i.test(alert.innerText)
    )
  );
  const refused = (await saved('replay'))[0].ledger;
  assert.deepEqual(refused.state, snapshot.ledger.state);
  assert.deepEqual(
    refused.commits.flatMap((row) => (row.decision ? [row.decision] : [])),
    [declined]
  );

  const visiblePrice = await page.$eval(
    '.simulation-desk .market-price',
    (element) => Number(element.innerText.replaceAll(',', ''))
  );
  assert(Number.isFinite(visiblePrice) && visiblePrice > 0);
  const stop = Number((visiblePrice / 2).toFixed(2));
  const target = Number((visiblePrice * 2).toFixed(2));
  await field('Quantity', '2');
  await field('Stop price', String(stop));
  await field('Target price', String(target));
  await activate('Submit simulated order');
  snapshot = await committed('replay', {
    fills: 0,
    decision: 'taken',
    order: 'pending',
  });
  assert.equal(snapshot.ledger.state.orders[0].stop, stop);
  assert.equal(snapshot.ledger.state.orders[0].target, target);
  const admittedAt = snapshot.ledger.state.asOf;
  await activate('Advance candle', true);
  snapshot = await committed('replay', {
    fills: 1,
    order: 'filled',
    advanceAfter: admittedAt,
  });
  assert.equal(snapshot.ledger.state.fills[0].size, 2);
  assert(
    snapshot.ledger.state.fills[0].barClosedAt <= snapshot.ledger.state.asOf
  );
  const firstFill = snapshot.ledger.state.fills[0];
  const signedPriceCost =
    snapshot.ledger.state.fill.spread / 2 + snapshot.ledger.state.fill.slippage;
  assert(
    Math.abs(firstFill.fillPrice - firstFill.basePrice - signedPriceCost) < 1e-9
  );
  assert.equal(firstFill.commission, snapshot.ledger.state.fill.commission);
  await page.waitForSelector('.simulation-desk [data-protection]');
  await page.waitForSelector('.simulation-desk [data-fill-reason="entry"]');
  await page.waitForFunction(
    () =>
      Number(
        document.querySelector('.simulation-desk [data-chart-markers]')?.dataset
          .chartMarkers
      ) >= 2
  );
  await assertCappedChart(snapshot.ledger.state.asOf);
  const replayBytes = snapshot.raw;

  await activate('Paper simulation');
  await inMode('paper');
  await field('Observation', 'Paper fixture observation');
  await activate('Save observation');
  await committed('paper', { fills: 0, decision: 'manual-note' });
  const disclosure = await page.waitForFunction(() =>
    Array.from(document.querySelectorAll('.simulation-desk summary')).find(
      (summary) => summary.innerText === 'Mechanical rule'
    )
  );
  await disclosure.click();
  await disclosure.dispose();
  await field(
    'Rule source',
    "function onBar(bar, api) { api.order('buy', 1); }"
  );
  await field('Rule inputs', '{}');
  await activate('Run mechanical rule');
  const paperBefore = await committed('paper', { fills: 0, order: 'pending' });
  assert.equal(paperBefore.ledger.state.orders[0].origin, 'rule');
  assert(
    paperBefore.ledger.state.receipts.some(
      (receipt) => receipt.ruleRevision?.id
    )
  );
  await page.evaluate(() => {
    window.proofInterruptPaper = true;
  });
  await activate('Advance candle', true);
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll('button')).some(
      (button) => button.innerText.trim() === 'Retry pending command'
    )
  );
  const interrupted = (await saved('paper'))[0].ledger;
  assert.equal(interrupted.state.fills.length, 0);
  assert(interrupted.pending?.id);
  await activate('Retry pending command', true);
  const paper = await committed('paper', {
    fills: 1,
    advanceAfter: paperBefore.ledger.state.asOf,
  });
  assert.notEqual(
    paper.ledger.state.scope.accountId,
    snapshot.ledger.state.scope.accountId
  );
  assert.equal(paper.ledger.pending, null);
  assert.equal(
    paper.ledger.state.receipts.filter(
      (receipt) => receipt.commandId === interrupted.pending.id
    ).length,
    1
  );
  assert.equal((await saved('replay'))[0].raw, replayBytes);
  await assertCappedChart(paper.ledger.state.asOf);
  await page.waitForFunction(
    () =>
      !document
        .querySelector('.simulation-desk')
        .innerText.includes('Decision evidence write could not be confirmed')
  );
  await page.screenshot({ path: join(out, 'paper-desktop.png') });

  await page.reload();
  await page.waitForSelector('canvas');
  assert.equal((await saved('replay'))[0].raw, replayBytes);
  assert.equal((await saved('paper'))[0].raw, paper.raw);

  await page.setViewport({ width: 375, height: 820 });
  const simulation = await page.$('[data-simulation-clock]');
  if (!simulation) await activate('Simulation', true);
  await activate('Replay simulation', true);
  await inMode('replay');
  await page.waitForFunction(
    () => document.documentElement.scrollWidth <= innerWidth
  );
  assert.equal((await saved('replay'))[0].ledger.state.fills.length, 1);
  await page.screenshot({ path: join(out, 'replay-375.png') });

  const damaged = '{invalid paper journal';
  await page.evaluate(
    (key, bytes) => localStorage.setItem(key, bytes),
    paper.key,
    damaged
  );
  await activate('Paper simulation', true);
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll('.simulation-desk [role=alert]')).some(
      (alert) => /failed|corrupt|integrity/i.test(alert.innerText)
    )
  );
  assert.equal(await page.$('.simulation-desk [data-simulation-clock]'), null);
  await activate('Replay simulation', true);
  await inMode('replay');
  assert.equal((await saved('replay'))[0].raw, replayBytes);
  assert.equal(
    await page.evaluate((key) => localStorage.getItem(key), paper.key),
    damaged
  );
  assert.deepEqual(errors, []);

  const result = {
    browser: await browser.version(),
    declinedWithoutOrder: true,
    invalidInputPreservedState: true,
    queuedThenFilled: true,
    displayedProtectionAndFill: true,
    chartCutoffMatchedCommittedClock: true,
    durableMechanicalOrder: true,
    interruptedFillRecoveredOnce: true,
    recoveryClearedPriorWarning: true,
    distinctClocksAndAccounts: true,
    replayAndPaperBytesPreservedOnReload: true,
    corruptPaperAllowsDirectReplayRecovery: true,
    keyboardAt375: true,
    pageErrors: errors,
  };
  await writeFile(
    join(out, 'browser.json'),
    JSON.stringify(result, null, 2) + '\n'
  );
  console.log(JSON.stringify(result));
} catch (error) {
  console.error(error);
  for (const mode of ['replay', 'paper']) {
    const ledgers = await saved(mode).catch(() => []);
    console.error(
      mode,
      ledgers.map(({ ledger }) => ({
        asOf: ledger.state.asOf,
        orders: ledger.state.orders.length,
        fills: ledger.state.fills.length,
        pending: ledger.pending?.command?.kind,
        lastCode: ledger.commits.at(-1)?.refusal?.code,
      }))
    );
  }
  console.error('Browser errors:', errors);
  console.error(
    await page.evaluate(() => document.body?.innerText?.slice(-3000))
  );
  await page.screenshot({ path: join(out, 'failure.png') });
  process.exitCode = 1;
} finally {
  await browser.close();
}
