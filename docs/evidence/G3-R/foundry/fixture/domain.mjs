import { defineContract } from '@victframework/contracts';
import { createInMemoryApplicationData } from '@victframework/application';
const fields = { id: 'string', symbol: 'string' };
const record = defineContract({
  id: 'fixture.workspace',
  revision: '1',
  presentationFields: fields,
  parse(input) {
    if (
      input &&
      typeof input === 'object' &&
      !Array.isArray(input) &&
      Object.keys(input).length === 2 &&
      typeof input.id === 'string' &&
      input.id.length &&
      ['XAUUSD', 'EURUSD'].includes(input.symbol)
    ) {
      return { ok: true, value: { id: input.id, symbol: input.symbol } };
    }
    return {
      ok: false,
      issues: [
        {
          path: '(root)',
          code: 'invalid_record',
          message: 'Expected an identified fixture instrument.',
        },
      ],
    };
  },
});
export const contracts = [record];
export const resource = {
  schema: 'vict.resource@1',
  id: 'workspace',
  revision: '1',
  identity: { key: 'id' },
  fields: [
    { name: 'id', type: 'string', required: true },
    { name: 'symbol', type: 'string', required: true },
  ],
  mutations: [
    {
      op: 'create',
      effect: 'write',
      inputContractId: record.id,
      permissions: ['workspace.save'],
    },
  ],
  queries: { list: {} },
  authorization: { effect: 'read' },
};
export const action = {
  kind: 'mutation',
  id: 'workspace.save',
  revision: '1',
  resourceId: 'workspace',
  resourceRevision: '1',
  op: 'create',
  inputContractId: record.id,
  inputContractRevision: '1',
};
export const createData = () =>
  createInMemoryApplicationData([resource], { contracts });
export const capabilityAction = {
  kind: 'capability',
  id: 'workspace.inspect',
  revision: '1',
  capabilityId: 'workspace.identity',
  capabilityRevision: '1',
  inputContractId: record.id,
  inputContractRevision: '1',
  outputContractId: record.id,
  outputContractRevision: '1',
};
