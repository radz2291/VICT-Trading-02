import assert from 'node:assert/strict';
import { preview } from 'vite';
import puppeteer from 'puppeteer-core';

const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN, headless: true });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const wait = (fn, ...args) => page.waitForFunction(fn, {timeout: 8000}, ...args);
  const click = (scope, label) => page.locator(scope + ' ::-p-aria(' + label + '[role="button"])').setTimeout(7000).click();
  const bytes = scope => page.evaluate(scope => Object.fromEntries(Object.entries(localStorage).filter(([key]) => key.includes(scope)).sort()), scope);
  await page.setViewport({width: 1200, height: 880});
  await page.goto(server.resolvedUrls.local[0]);
  await wait(() => ['#first', '#second'].every(scope => document.querySelector(scope + ' .market-price')?.innerText.match(/\d/)));
  await click('#second', 'Mark silver level');
  await wait(() => Object.values(localStorage).some(v => v.includes('"symbol":"SILVER"') && v.includes('"levels":[{')));
  const secondBefore = await bytes('external-silver');

  await page.evaluate(() => {
    const scope = document.querySelector('#second');
    scope.style.setProperty('--vict-color-surface', '#f9baf4');
    scope.style.setProperty('--vict-font-sizeBase', '22px');
    scope.style.setProperty('--vict-font-family', 'monospace');
    scope.style.setProperty('--vict-density', '0.7');
  });
  await wait(() => {
    const first = document.querySelector('#first .plot-height');
    const second = document.querySelector('#second .plot-height');
    const s = getComputedStyle(second);
    if (s.fontSize !== '22px' || s.fontFamily !== 'monospace' || getComputedStyle(first).fontSize === '22px') return false;
    return [...second.querySelectorAll('canvas')].some(canvas => {
      const [r,g,b,a] = canvas.getContext('2d').getImageData(1,1,1,1).data;
      return r === 249 && g === 186 && b === 244 && a === 255;
    });
  });
  assert.deepEqual(await bytes('external-silver'), secondBefore);
  await click('#second', 'SILVER');
  const popupState = await page.$eval('[data-select-content][data-state="open"]', popup => ({
    scope: popup.closest('#second')?.id,
    surface: getComputedStyle(popup).getPropertyValue('--vict-color-surface').trim(),
    font: getComputedStyle(popup).fontFamily,
  }));
  assert.deepEqual(popupState, {scope:'second',surface:'#f9baf4',font:'monospace'});
  await page.keyboard.press('Escape');
  await wait(() => !document.querySelector('[data-select-content][data-state="open"]'));
  await click('#first', 'Replay');
  await click('#first', 'Start replay');
  await click('#first', 'Play');
  const movingFrom = await page.$eval('#first .chart-footer time', el => el.innerText);
  await wait(before => document.querySelector('#first .chart-footer time').innerText !== before, movingFrom);
  await click('nav', 'Unmount first workspace');
  await wait(() => !document.querySelector('#first'));
  const firstAfterUnmount = await bytes('external-copper');
  await new Promise(resolve => setTimeout(resolve, 1450));
  assert.deepEqual(await bytes('external-copper'), firstAfterUnmount);
  assert.deepEqual(await bytes('external-silver'), secondBefore);
  const secondChart = await page.$('#second .chart-region canvas');
  assert(secondChart);
  await click('nav', 'Remount first workspace');
  await wait(() => document.querySelector('#first .chart-footer')?.innerText.includes('Blind replay'));
  assert.deepEqual(await bytes('external-copper'), firstAfterUnmount);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({browser:await browser.version(), canvasPixel:'#f9baf4', resizedPlotFont:'22px monospace', popupState, themeKeptDrawingBytes:true, activeReplayUnmountKeptBytes:true, otherMountKeptBytes:true, remountRestoredReplay:true, errors},null,2));
} finally {
  await browser.close();
  server.httpServer.closeAllConnections();
  await new Promise(resolve => server.httpServer.close(resolve));
}
