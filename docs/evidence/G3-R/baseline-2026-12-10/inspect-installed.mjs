// Pass the package.json of the external npm consumer, after installing the baseline archives.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

const consumer = resolve(process.argv[2]);
const fromConsumer = createRequire(consumer);
const lock = JSON.parse(await readFile(resolve(dirname(consumer), 'package-lock.json'), 'utf8'));
const records = [];
for (const [name, version] of [['chart-workspace', '0.1.2'], ['trading-kit', '0.2.2']]) {
  const id = '@vict-trading/' + name;
  const file = 'vict-trading-' + name + '-' + version + '.tgz';
  const archive = await readFile(new URL('../../../../packages/' + name + '/' + file, import.meta.url));
  const entry = lock.packages['node_modules/' + id];
  assert.equal(entry.version, version);
  assert.equal(entry.integrity, 'sha512-' + createHash('sha512').update(archive).digest('base64'));
  const api = await import(pathToFileURL(fromConsumer.resolve(id)).href);
  records.push({id, version, archiveSha256: createHash('sha256').update(archive).digest('hex'), integrity: entry.integrity, runtimeExports: Object.keys(api).sort()});
}
const kit = await import(pathToFileURL(fromConsumer.resolve('@vict-trading/trading-kit')).href);
const clock = kit.createReplayClock({start: 900, horizon: 900});
const data = kit.createDataSession({clock, source: {bars: [{time: 0, open: 1, high: 2, low: 1, close: 2, volume: 1}]}, rules: {symbol: 'TEST', baseTimeframe: '15m'}});
assert.equal(data.bars({granularity: '15m'}).bars.length, 1);
assert.deepEqual(kit.TF_SECONDS, {'15m': 900, '1h': 3600, '4h': 14400});
const refusals = {};
for (const timeframe of ['1d', '1w']) {
  assert.throws(() => data.bars({granularity: timeframe}), (error) => {
    refusals[timeframe] = error.message;
    return error.message === 'unknown granularity: ' + timeframe;
  });
}
console.log(JSON.stringify({node: process.version, packages: records, timeframesSeconds: kit.TF_SECONDS, refusals}, null, 2));
