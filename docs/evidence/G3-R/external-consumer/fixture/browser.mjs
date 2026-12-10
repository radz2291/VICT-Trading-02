import assert from 'node:assert/strict';
import { preview } from 'vite';
import puppeteer from 'puppeteer-core';

const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN, headless: true });
try {
  const page = await browser.newPage();
  const faults = [];
  page.on('pageerror', (err) => faults.push(err.message));
  await page.setViewport({ width: 1320, height: 900 });
  await page.evaluateOnNewDocument(() => {
    if (location.protocol !== 'http:' || sessionStorage.getItem('legacy-seeded')) return;
    for (const key of ['g1.levels.v1','g1.workspace.v1','g2.replay.v1','g3.scripts.v1','g3.runs.v1']) {
      if (localStorage.getItem(key) === null) localStorage.setItem(key, 'legacy sentinel ' + key);
    }
    sessionStorage.setItem('legacy-seeded', 'true');
  });
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForSelector('#first canvas');
  await page.waitForSelector('#second canvas');
  const visible = (scope) => page.$eval(scope, (element) => element.innerText);
  const click = async (scope, label) => {
    await page.locator(scope + ' ::-p-aria(' + label + '[role="button"])').setTimeout(6000).click();
  };
  const storageBytes = (prefix) => page.evaluate((prefix) => Object.fromEntries(
    Object.keys(localStorage).filter(key => key.includes(prefix)).sort().map(key => [key, localStorage.getItem(key)])
  ), prefix);
  const unchangedLegacy = async () => {
    const keys = ['g1.levels.v1','g1.workspace.v1','g2.replay.v1','g3.scripts.v1','g3.runs.v1'];
    const values = await page.evaluate(keys => keys.map(key => localStorage.getItem(key)), keys);
    assert.deepEqual(values, keys.map(key => 'legacy sentinel ' + key));
  };
  const waitForStorageChange = (prefix, oldBytes) => page.waitForFunction(
    (prefix, oldBytes) => {
      const snapshot = Object.fromEntries(Object.keys(localStorage).filter(key => key.includes(prefix)).sort().map(key => [key, localStorage.getItem(key)]));
      return JSON.stringify(snapshot) !== JSON.stringify(oldBytes);
    }, { timeout: 7500 }, prefix, oldBytes
  );
  assert.match(await visible('#first'), /COPPER/);
  assert.match(await visible('#second'), /SILVER/);
  await page.screenshot({ path: 'external-desktop.png' });
  await unchangedLegacy();
  const secondBefore = await storageBytes('external-silver');
  const firstBefore = await storageBytes('external-copper');
  await click('#first', 'Add level');
  await waitForStorageChange('external-copper', firstBefore);
  assert.deepEqual(await storageBytes('external-silver'), secondBefore);
  const firstSaved = await storageBytes('external-copper');
  await page.click('nav input[type=checkbox]');
  await click('#first', 'Add level');
  await page.waitForFunction(() => /refus|fail|unable|error/i.test(document.querySelector('#first').innerText), { timeout: 7000 });
  assert.deepEqual(await storageBytes('external-copper'), firstSaved);
  await page.click('nav input[type=checkbox]');
  await click('#first', 'Add level');
  await waitForStorageChange('external-copper', firstSaved);
  await click('nav', 'Unmount first workspace');
  await page.waitForSelector('#first', { hidden: true });
  await click('#second', 'Mark silver level');
  await waitForStorageChange('external-silver', secondBefore);
  await click('nav', 'Remount first workspace');
  await page.waitForSelector('#first canvas');
  const saved = await storageBytes('external-copper');
  await page.reload();
  await page.waitForSelector('#first canvas');
  assert.deepEqual(await storageBytes('external-copper'), saved);
  await unchangedLegacy();
  const widths = [];
  for (const width of [768, 375]) {
    await page.setViewport({ width, height: 850 });
    await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth);
    widths.push(width);
  }
  await page.screenshot({ path: 'external-phone.png' });
  assert.deepEqual(faults, []);
  console.log(JSON.stringify({ browser: await browser.version(), instruments: ['COPPER','SILVER'],
    separateMounts: true, isolatedWrites: true, storageRefusalRecovered: true, reloadPreserved: true,
    legacyKeysPreserved: 5, remountPassed: true, canonicalLabelAction: 'Mark silver level',
    widths, pageErrors: faults }, null, 2));
} finally {
  await browser.close();
  server.httpServer.closeAllConnections();
  await new Promise(resolve => server.httpServer.close(resolve));
}
