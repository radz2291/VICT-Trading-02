import { compileApplication } from '@victframework/application';
import { catalogDescriptors } from '@victframework/ui-svelte';
import {
  chartDescriptor,
  chartNode,
  drawingButton,
} from '@vict-trading/workspace-svelte/document';

const contract = {
  id: 'chart.command',
  revision: '1',
  presentationFields: { intent: 'string' },
};
const action = {
  id: 'draw',
  revision: '1',
  kind: 'capability',
  capabilityId: 'draw',
  capabilityRevision: '1',
  inputContractId: contract.id,
  inputContractRevision: '1',
  outputContractId: contract.id,
  outputContractRevision: '1',
};
const document = {
  schema: 'vict.ui-document@1',
  id: 'market',
  revision: '1',
  root: 'root',
  componentDefinitions: {},
  assets: {},
  styleSources: {},
  tokens: {},
  conditions: {},
  localState: {},
  nodes: {
    root: {
      id: 'root',
      kind: 'element',
      tag: 'section',
      children: ['chart', 'level'],
    },
    chart: chartNode('chart', 'Market candles', {
      invokeAction: {
        actionId: 'draw',
        input: { intent: { type: 'ref', path: '$output' } },
      },
    }),
    level: drawingButton('level', 'Level at last close', 'draw', {
      intent: { type: 'literal', value: 'last-close' },
    }),
  },
};
export const descriptors = [...catalogDescriptors, chartDescriptor];
const compiled = compileApplication({
  application: {
    schema: 'vict.application@3',
    id: 'proof',
    revision: '1',
    name: 'Chart proof',
    compatibility: { applicationSchema: 'vict.application@3' },
    composition: {
      navigation: 'sidebar',
      responsive: { navigationAt: 'small' },
    },
    routes: [{ id: 'home', path: '/', screenId: 'market' }],
    screens: [
      {
        id: 'market',
        title: 'Market',
        uiDocument: { documentId: 'market', revision: '1' },
      },
    ],
    actions: [action],
    resources: [],
    views: [],
    forms: [],
    components: [],
  },
  resources: [],
  contracts: [contract],
  capabilities: [{ id: 'draw', revision: '1' }],
  uiDocuments: [{ document }],
  uiExtensions: descriptors,
});
if (
  !compiled.ok ||
  compiled.uiIssues?.some((issue) => issue.severity === 'error')
)
  throw Error(JSON.stringify(compiled));
export const plan = compiled.plan.documentPlans['market@1'];
if (plan.diagnostics.some((d) => d.severity === 'error'))
  throw Error(JSON.stringify(plan.diagnostics));
