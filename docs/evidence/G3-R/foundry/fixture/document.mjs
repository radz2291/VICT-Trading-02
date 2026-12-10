import { action, contracts, resource } from './domain.mjs';
import { compileApplication } from '@victframework/application';
import { catalogDescriptors } from '@victframework/ui-svelte';
const literal = (value) => ({ type: 'literal', value });
const button = (id, label, symbol) => ({
  id,
  kind: 'component',
  definitionId: 'vict.catalog.button',
  revision: '1',
  props: { label: literal(label) },
  outputs: {
    press: {
      invokeAction: {
        actionId: action.id,
        input: { id: literal(id), symbol: literal(symbol) },
      },
    },
  },
});
const document = {
  schema: 'vict.ui-document@1',
  id: 'workspace.screen',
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
      children: ['save', 'invalid'],
    },
    save: button('save', 'Save fixture workspace', 'XAUUSD'),
    invalid: button('invalid', 'Try unsupported instrument', 'INVALID'),
  },
};
const definition = {
  schema: 'vict.application@3',
  id: 'qualification',
  revision: '1',
  name: 'Trading qualification',
  compatibility: { applicationSchema: 'vict.application@3' },
  composition: { navigation: 'sidebar', responsive: { navigationAt: 'small' } },
  routes: [{ id: 'home', path: '/', screenId: 'workspace' }],
  screens: [
    {
      id: 'workspace',
      title: 'Workspace',
      uiDocument: { documentId: document.id, revision: '1' },
    },
  ],
  actions: [action],
  resources: [{ resourceId: resource.id, revision: '1' }],
  views: [],
  forms: [],
  components: [],
};
const compiled = compileApplication({
  application: definition,
  resources: [resource],
  contracts: contracts.map(({ id, revision, presentationFields }) => ({
    id,
    revision,
    presentationFields,
  })),
  uiDocuments: [{ document }],
  uiExtensions: catalogDescriptors,
});
if (
  !compiled.ok ||
  compiled.uiIssues?.some((issue) => issue.severity === 'error')
)
  throw Error(JSON.stringify(compiled));
export const plan = compiled.plan;
export const ui = plan.documentPlans['workspace.screen@1'];
if (!ui || !plan.actions[action.id])
  throw Error('Required mounted action or UI document is missing.');
if (ui.diagnostics?.some((diagnostic) => diagnostic.severity === 'error'))
  throw Error(JSON.stringify(ui.diagnostics));
export const stock = catalogDescriptors.map(({ id, revision }) => ({
  id,
  revision,
}));
