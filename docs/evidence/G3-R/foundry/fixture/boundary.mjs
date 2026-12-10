import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createData, action } from './domain.mjs';
const dir = fileURLToPath(new URL('./', import.meta.url));
const data = createData();
const save = (input, permissions) =>
  data.mutate(
    { resourceId: action.resourceId, op: action.op, input },
    { effect: 'write', permissions }
  );
const rows = async () =>
  (
    await data.query(
      { resourceId: action.resourceId, op: 'list' },
      { effect: 'read', permissions: [] }
    )
  ).rows;
const fixture = { id: 'accepted', symbol: 'EURUSD' };
assert.equal((await save(fixture, ['workspace.save'])).ok, true);
const denied = await save({ id: 'denied', symbol: 'XAUUSD' }, []);
assert.equal(denied.code, 'DATA_UNAUTHORIZED');
const wrongType = await save({ id: 'wrong-type', symbol: ['EURUSD'] }, [
  'workspace.save',
]);
assert.equal(wrongType.code, 'DATA_CONTRACT_REJECTED');
assert.deepEqual(await rows(), [fixture]);
const cli = 'node_modules/@victframework/scaffolder/dist/cli.js';
const invoke = (args) =>
  JSON.parse(
    execFileSync(process.execPath, [cli, ...args], {
      cwd: dir,
      encoding: 'utf8',
    })
  );
const hostCatalog = invoke(['catalog']);
const componentCatalog = invoke([
  'composite',
  'catalog',
  '.',
  './catalog-adapter.mjs',
]);
const expected = JSON.parse(
  readFileSync(new URL('./stock.json', import.meta.url), 'utf8')
);
assert.deepEqual(
  componentCatalog.components,
  expected.map((item) => item.id)
);
console.log(
  JSON.stringify(
    {
      source: '55d64f119dfd694bbd4c5031fc4a97862c7e5c8b',
      inputRefusal: wrongType.code,
      missingGrant: denied.code,
      rows: await rows(),
      hostCatalog,
      componentCatalog,
    },
    null,
    2
  )
);
