import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { action, capabilityAction, contracts } from './domain.mjs';
import { checked as compileAuthoredSource } from '@victframework/scaffolder/composite';
import { createRuntime, createInMemoryStores } from '@victframework/runtime';
import { defineCapability } from '@victframework/sdk';
import { nativeOptions } from './catalog-adapter.mjs';
const cli = fileURLToPath(
  new URL(
    './node_modules/@victframework/scaffolder/dist/cli.js',
    import.meta.url
  )
);
const adapter = fileURLToPath(
  new URL('./catalog-adapter.mjs', import.meta.url)
);
const dir = mkdtempSync(join(tmpdir(), 'vtrade-authoring-'));
const docId = 'workspace.screen';
const doc = {
  schema: 'vict.ui-document@1',
  id: docId,
  revision: '1',
  root: 'save',
  componentDefinitions: {},
  assets: {},
  styleSources: {},
  tokens: {},
  conditions: {},
  localState: {},
  nodes: {
    save: {
      id: 'save',
      kind: 'component',
      definitionId: 'vict.catalog.button',
      revision: '1',
      props: { label: { type: 'literal', value: 'Save fixture workspace' } },
    },
  },
};
const file = 'declarations/workspace.yaml';
const app = {
  format: 'vict-composite@1',
  app: {
    id: 'qualification',
    revision: '1',
    name: 'Trading qualification',
    composition: {},
  },
  modules: [file],
};
const fragment = {
  id: 'workspace',
  routes: [{ id: 'home', path: '/', screenId: 'workspace' }],
  screens: [
    {
      id: 'workspace',
      title: 'Workspace',
      uiDocument: { documentId: docId, revision: '1' },
    },
  ],
  actions: [action],
  documents: [doc],
};
const run = (cmd, input) => {
  const args = [cli, 'composite', cmd, dir, adapter];
  if (input) {
    const request = join(dir, cmd + '.json');
    writeFileSync(request, JSON.stringify(input));
    args.push(request);
  }
  return JSON.parse(
    execFileSync(process.execPath, args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  );
};
let resourceRefusal;
try {
  run('scaffold', { app, fragments: [[file, fragment]] });
} catch (error) {
  resourceRefusal = JSON.parse(String(error.stderr)).message;
}
assert.match(resourceRefusal, /UNKNOWN_RESOURCE_REFERENCE/);
fragment.actions = [capabilityAction];
const scaffold = run('scaffold', { app, fragments: [[file, fragment]] });
const wire = {
  module: 'workspace',
  document: docId,
  node: 'save',
  action: capabilityAction.id,
  input: {
    id: { type: 'literal', value: 'saved' },
    symbol: { type: 'literal', value: 'XAUUSD' },
  },
};
const before = readFileSync(join(dir, file), 'utf8');
let refusal;
try {
  run('wire', { ...wire, action: 'undeclared' });
} catch (error) {
  refusal = JSON.parse(String(error.stderr)).message;
}
assert.match(refusal, /Unresolved action undeclared/);
assert.equal(readFileSync(join(dir, file), 'utf8'), before);
const wired = run('wire', wire);
const checked = run('check');
assert.equal(checked.app, 'qualification');
assert.deepEqual(checked.actions, [capabilityAction.id]);
assert(readFileSync(join(dir, file), 'utf8').includes('invokeAction:'));
const { plan } = compileAuthoredSource(dir, nativeOptions);
const selected = plan.actions[capabilityAction.id];
const runtime = createRuntime({ stores: createInMemoryStores() });
let invocations = 0;
runtime.registerCapability(
  defineCapability({
    id: selected.capabilityId,
    revision: selected.capabilityRevision,
    effect: 'pure',
    input: contracts[0],
    output: contracts[0],
    invoke: (value) => {
      invocations += 1;
      return value;
    },
  })
);
const activation = await runtime.activate({
  id: 'qualification',
  entry: 'inspect',
  nodes: [
    {
      id: 'inspect',
      capability: selected.capabilityId,
      input: selected.inputContractId,
    },
  ],
  edges: [],
});
assert(activation.ok);
const good = await runtime.run(
  { id: 'saved', symbol: 'XAUUSD' },
  { mode: 'normal' }
);
assert.equal(good.status, 'completed');
assert.equal(good.activationVersion, activation.activationVersion);
assert.deepEqual(good.output, { id: 'saved', symbol: 'XAUUSD' });
const bad = await runtime.run(
  { id: 'bad', symbol: ['XAUUSD'] },
  { mode: 'normal' }
);
assert.notEqual(bad.status, 'completed');
assert.equal(invocations, 1);
console.log(
  JSON.stringify(
    {
      scaffold,
      resourceRefusal,
      refusal,
      wired,
      checked,
      capability: {
        action: selected.id,
        capability: selected.capabilityId,
        activationVersion: activation.activationVersion,
        accepted: { status: good.status, output: good.output },
        refused: { status: bad.status },
        invocations,
      },
    },
    null,
    2
  )
);
