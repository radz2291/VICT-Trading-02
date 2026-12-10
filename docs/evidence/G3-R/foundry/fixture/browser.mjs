import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
const root = fileURLToPath(new URL('./dist/', import.meta.url));
const server = createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  if (!/^\/(?:index\.html|assets\/[\w.-]+)?$/.test(pathname)) {
    res.writeHead(404).end();
    return;
  }
  const path = join(root, pathname === '/' ? 'index.html' : pathname.slice(1));
  try {
    const content = await readFile(path);
    res
      .writeHead(200, {
        'Content-Type':
          {
            '.html': 'text/html',
            '.js': 'text/javascript',
            '.css': 'text/css',
          }[extname(path)] || 'application/octet-stream',
      })
      .end(content);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const browser = await puppeteer.launch({
  headless: true,
  executablePath: process.env.CHROME_BIN,
});
try {
  const page = await browser.newPage(),
    errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto('http://127.0.0.1:' + server.address().port);
  const click = async (label) => {
    try {
      await page
        .locator('::-p-aria(' + label + '[role="button"])')
        .setTimeout(8000)
        .click();
    } catch (error) {
      throw Error(
        label +
          ' unavailable: ' +
          JSON.stringify({
            errors,
            body: await page.$eval('body', (e) => e.innerText),
          }),
        { cause: error }
      );
    }
  };
  await click('Save fixture workspace');
  await page.waitForFunction(() =>
    document.querySelector('output').textContent.includes('"ok":true')
  );
  const accepted = JSON.parse(await page.$eval('output', (e) => e.textContent));
  assert.equal(accepted.id, 'workspace.save');
  assert.deepEqual(accepted.rows, [{ id: 'save', symbol: 'XAUUSD' }]);
  await click('Try unsupported instrument');
  await page.waitForFunction(() =>
    document.querySelector('output').textContent.includes('"ok":false')
  );
  const refused = JSON.parse(await page.$eval('output', (e) => e.textContent));
  assert.equal(refused.code, 'DATA_CONTRACT_REJECTED');
  assert.deepEqual(refused.rows, accepted.rows);
  assert.deepEqual(errors, []);
  const catalog = accepted.stock;
  assert(catalog.some((item) => item.id === 'vict.catalog.button'));
  const descriptors = JSON.parse(
    await page.$eval('#installed-catalog', (e) => e.textContent)
  );
  assert.deepEqual(
    descriptors.map(({ id, revision }) => ({ id, revision })),
    catalog
  );
  await writeFile(
    new URL('./stock.json', import.meta.url),
    JSON.stringify(descriptors, null, 2) + '\n'
  );
  const receipt = {
    source: '55d64f119dfd694bbd4c5031fc4a97862c7e5c8b',
    browser: await browser.version(),
    action: accepted.id,
    accepted: { rows: accepted.rows },
    refused: { code: refused.code, rows: refused.rows },
    catalog,
    errors,
  };
  console.log(JSON.stringify(receipt, null, 2));
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
