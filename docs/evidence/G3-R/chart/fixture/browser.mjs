import assert from 'node:assert/strict';
import { preview } from 'vite';
import puppeteer from 'puppeteer-core';
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_BIN,
  headless: true,
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  await page.setViewport({ width: 1200, height: 800 });
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForSelector('#view1 canvas', { timeout: 8000 });
  await page.click('#view0 button');
  await page.waitForFunction(() => window.probe.models[0].records.length === 1);
  const plot = await page.$('#view0 [data-ui-part="plot"]');
  const box = await plot.boundingBox();
  await page.mouse.click(box.x + box.width * 0.35, box.y + box.height * 0.35);
  await page.waitForFunction(() => window.probe.models[0].records.length === 2);
  await page.click('#view1 button');
  await page.waitForFunction(() => window.probe.models[1].records.length === 1);
  const second = await page.evaluate(() =>
    window.probe.models[1].view.captureLink()
  );
  const results = await page.evaluate(async () => {
    const [gold, euro] = window.probe.models;
    const id = gold.records[1].id;
    const send = (kind, fields) =>
      gold.dispatch('draw', { intent: gold.intent(kind, fields) });
    const edited = await send('edit', {
      id,
      price: 1999.23,
      note: 'Journal reference',
    });
    const moved = await send('move', { id, price: 1999.25 });
    const refused = await gold.dispatch('draw', {
      intent: euro.intent('move', { id, price: 7 }),
    });
    const wrongType = await send('move', { id, price: ['1999.25'] });
    const retained = gold.records.find((row) => row.id === id);
    const removed = await send('remove', { id });
    const undo = await gold.workspace.undo();
    const restored = gold.records.find((row) => row.id === id);
    const redo = await gold.workspace.redo();
    return {
      edited,
      moved,
      refused,
      wrongType,
      retained,
      removed,
      undo,
      restored,
      redo,
    };
  });
  assert(
    results.edited.ok &&
      results.moved.ok &&
      results.removed.ok &&
      results.undo.ok &&
      results.redo.ok
  );
  assert.equal(results.wrongType.code, 'INVALID_INPUT');
  assert.equal(results.refused.code, 'INVALID_INPUT');
  assert.deepEqual(results.restored, results.retained);
  assert.equal(results.retained.note, 'Journal reference');
  const viewport = await page.evaluate(async () => {
    const [gold, euro] = window.probe.models;
    const link = gold.view.captureLink();
    const accepted = gold.view.restoreLink({
      ...link,
      range: { from: gold.bars[16].time, to: gold.bars[40].time },
    });
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))
    );
    return {
      accepted,
      wrongContext: euro.view.restoreLink(link),
      range: gold.view.captureLink().range,
    };
  });
  assert(viewport.accepted && !viewport.wrongContext);
  assert(
    viewport.range.from > 1700000000 && viewport.range.to < 1700080100,
    'Journal link must zoom into the chosen interval'
  );
  await page.evaluate(() => {
    const [gold] = window.probe.models;
    gold.refresh({ bars: [...gold.bars] });
    document
      .querySelector('#view0')
      .style.setProperty('--vict-color-surface', '#284563');
  });
  await page.waitForFunction(
    () => {
      const canvases = document.querySelectorAll('#view0 canvas');
      return [...canvases].some((canvas) => {
        const ctx = canvas.getContext('2d');
        if (!ctx || canvas.width < 10 || canvas.height < 10) return false;
        const bytes = ctx.getImageData(0, 0, 10, 10).data;
        for (let i = 0; i < bytes.length; i += 4)
          if (bytes[i] === 40 && bytes[i + 1] === 69 && bytes[i + 2] === 99)
            return true;
        return false;
      });
    },
    { timeout: 5000 }
  );
  const after = await page.evaluate(
    () => window.probe.models[0].view.captureLink().range
  );
  assert.deepEqual(after, viewport.range);
  const euroPlot = await page.$('#view1 [data-ui-part="plot"]');
  const euroBox = await euroPlot.boundingBox();
  await page.mouse.move(euroBox.x + euroBox.width * 0.45, euroBox.y + euroBox.height * 0.5);
  await page.waitForFunction(() => /UTC · O \d+\.\d{5} H/.test(document.querySelector('#view1 output').textContent));
  const hasOverlay = () =>
    [...document.querySelectorAll('#view0 canvas')].some((canvas) => {
      if (!canvas.width || !canvas.height) return false;
      const bytes = canvas
        .getContext('2d')
        .getImageData(0, 0, canvas.width, canvas.height).data;
      for (let i = 0; i < bytes.length; i += 4)
        if (bytes[i] === 237 && bytes[i + 1] === 0 && bytes[i + 2] === 250)
          return true;
      return false;
    });
  assert.equal(
    await page.evaluate(hasOverlay),
    true,
    'Explicit overlay color survives the theme change'
  );
  await page.evaluate(() =>
    window.probe.models[0].refresh({ contextId: 'replay-at-12' })
  );
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve))
      )
  );
  assert.equal(
    await page.evaluate(hasOverlay),
    false,
    'Stale current overlay must be removed on replay switch'
  );
  await page.evaluate(() =>
    window.probe.models[0].refresh({ contextId: 'synthetic-current' })
  );
  await page.waitForFunction(hasOverlay);
  await page.evaluate(() => window.probe.mountFirst(false));
  await page.waitForFunction(
    () =>
      !document.querySelector('#view0 canvas') &&
      window.probe.models[0].view.captureLink() === null
  );
  assert.deepEqual(
    await page.evaluate(() => window.probe.models[1].view.captureLink()),
    second
  );
  await page.click('#view1 button');
  await page.waitForFunction(() => window.probe.models[1].records.length === 2);
  await page.evaluate(() => window.probe.mountFirst(true));
  await page.waitForSelector('#view0 canvas');
  await page.setViewport({ width: 375, height: 780 });
  await page.click('#view0 button');
  await page.waitForFunction(() => window.probe.models[0].records.length === 2);
  assert.deepEqual(errors, []);
  await page.screenshot({path:'two-charts-375.png',fullPage:true});
  console.log(
    JSON.stringify(
      {
        browser: await browser.version(),
        acceptedStockClickAndPointer: true,
        editMoveRemoveUndoRedo: true,
        wrongType: results.wrongType.code,
        wrongContext: results.refused.code,
        canvasColor: '#284563',
        selectedViewport: after,
        overlayRemovedInReplay: true,
        independentTeardown: true,
        remountAt375: true,
        errors,
      },
      null,
      2
    )
  );
} finally {
  await browser.close();
  server.httpServer.closeAllConnections();
  await new Promise((resolve) => server.httpServer.close(resolve));
}
