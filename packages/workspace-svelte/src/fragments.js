import { compileApplication } from '@victframework/application';
import { catalogDescriptors } from '@victframework/ui-svelte';
import { chartDescriptor, chartNode, drawingButton } from './document.js';
import { simulationPermissions, simulationDocuments } from './simulation-declarations.js';

const literal = (value) => ({ type: 'literal', value });
const ref = (path) => ({ type: 'ref', path });
const definitions = {
  ...simulationPermissions,
  instrument: 'workspace.configure',
  timeframe: 'workspace.configure',
  drawings: 'workspace.inspect',
  replay: 'workspace.inspect',
  scripts: 'workspace.inspect',
  appearance: 'workspace.inspect',
  theme: 'workspace.configure',
  layout: 'workspace.configure',
  chartLink: 'workspace.inspect',
  copyChartLink: 'workspace.inspect',
  close: 'workspace.inspect',
  draw: 'workspace.draw',
  addLevel: 'workspace.draw',
  selectLevel: 'workspace.inspect',
  saveLevel: 'workspace.draw',
  removeLevel: 'workspace.draw',
  undo: 'workspace.draw',
  redo: 'workspace.draw',
  startReplay: 'workspace.replay',
  pickCandle: 'workspace.replay',
  candlePicked: 'workspace.replay',
  replayDay: 'workspace.replay',
  replayCandle: 'workspace.replay',
  step: 'workspace.replay',
  play: 'workspace.replay',
  pause: 'workspace.replay',
  restore: 'workspace.replay',
  reset: 'workspace.replay',
  current: 'workspace.replay',
  template: 'scripts.write',
  selectDraft: 'scripts.read',
  saveScript: 'scripts.write',
  removeScript: 'scripts.write',
  run: 'scripts.run',
  selectRun: 'scripts.read',
  selectPlot: 'scripts.read',
  compare: 'scripts.read',
};
export const workspacePermissions = [...new Set(Object.values(definitions))];
export const descriptors = [...catalogDescriptors, chartDescriptor];
const contract = {
  id: 'workspace.command.input',
  revision: '1',
  presentationFields: { value: 'string' },
};
const actionId = (name) => 'trading.' + name.toLowerCase();
const resources = Object.keys(definitions).map((name) => ({
  schema: 'vict.resource@1',
  id: actionId(name),
  revision: '1',
  identity: { key: 'id' },
  fields: [
    { name: 'id', type: 'string', required: true },
    { name: 'value', type: 'string', required: true },
  ],
  mutations: [
    {
      op: name,
      effect: 'write',
      permissions: [definitions[name]],
      inputContractId: contract.id,
    },
  ],
}));
const actions = Object.keys(definitions).map((name) => ({
  kind: 'mutation',
  id: actionId(name),
  revision: '1',
  resourceId: actionId(name),
  resourceRevision: '1',
  op: name,
  inputContractId: contract.id,
  inputContractRevision: '1',
}));
const viewTypes = {};
function binding(key, type) {
  viewTypes[key] = type;
  return ref('view.' + key);
}
function button(name, label, command = name, value = '', disabled) {
  return drawingButton(
    name,
    label,
    actionId(command),
    { value: literal(value) },
    disabled && binding(disabled, 'boolean'),
  );
}
function select(name, command, value, options) {
  return {
    id: name,
    kind: 'component',
    definitionId: 'vict.catalog.select',
    revision: '1',
    props: {
      value: binding(value, 'string'),
      options: binding(options, 'array'),
    },
    outputs: {
      valueChange: {
        invokeAction: {
          actionId: actionId(command),
          input: { value: ref('$output') },
        },
      },
    },
  };
}
function fragment(id, children) {
  return {
    schema: 'vict.ui-document@1',
    id,
    revision: '1',
    root: 'controls',
    componentDefinitions: {},
    assets: {},
    styleSources: {},
    tokens: {},
    conditions: {},
    localState: {},
    nodes: Object.fromEntries(
      [
        {
          id: 'controls',
          kind: 'element',
          tag: 'div',
          children: children.map((x) => x.id),
        },
        ...children,
      ].map((x) => [x.id, x]),
    ),
  };
}
export function workspaceDocuments() {
  return [
    fragment('instrument', [
      select('symbol', 'instrument', 'symbol', 'instruments'),
    ]),
    fragment(
      'timeframes',
      ['15m', '1h', '4h'].map((s, i) => ({
        id: 'tf' + i,
        kind: 'component',
        definitionId: 'vict.catalog.toggle',
        revision: '1',
        props: {
          label: literal(s),
          pressed: binding('tf' + i, 'boolean'),
          disabled: binding('tf' + i, 'boolean'),
        },
        outputs: {
          pressedChange: {
            invokeAction: {
              actionId: actionId('timeframe'),
              input: { value: literal(s) },
            },
          },
        },
      })),
    ),
    fragment('panels', [
      button('replay', 'Replay'),
      button('scripts', 'Scripts'),
      button('simulation', 'Simulation'),
      button('appearance', 'View settings'),
    ]),
    ...simulationDocuments({fragment,binding,actionId,drawButton:drawingButton,chartNode,literal}),
    fragment('drawing', [
      button('addLevel', 'Add level'),
      button('drawings', 'Drawings'),
      button('undo', 'Undo', 'undo', '', 'noUndo'),
      button('redo', 'Redo', 'redo', '', 'noRedo'),
    ]),
    fragment('pricechart', [
      chartNode('candles', 'Market candles',
        { invokeAction: { actionId: actionId('draw'), input: { value: ref('$output') } } },
        {
          enabled: binding('pickingCandle', 'boolean'),
          output: { invokeAction: { actionId: actionId('candlePicked'), input: { value: ref('$output') } } },
        }),
    ]),
    fragment('closepanel', [button('close', 'Close panel')]),
    fragment('levels', [
      select('selectedLevel', 'selectLevel', 'levelId', 'levels'),
    ]),
    fragment('editlevel', [
      button('saveLevel', 'Save level'),
      button('removeLevel', 'Remove level'),
    ]),
    fragment('start', [button('startReplay', 'Start replay')]),
    fragment('pickcandle', [button('pickCandle', 'Pick a candle', 'pickCandle', '', 'pickingCandle')]),
    fragment('replaydays', [select('replayDay', 'replayDay', 'day', 'days')]),
    fragment('replaycandles', [select('replayCandle', 'replayCandle', 'replayCandle', 'replayCandles')]),
    fragment('theme', [select('theme', 'theme', 'theme', 'themes')]),
    fragment('layout', [select('layout', 'layout', 'layout', 'layouts')]),
    fragment('chartlink', [button('chartLink', 'Get chart link')]),
    fragment('copychartlink', [button('copyChartLink', 'Copy link')]),
    fragment('replaytools', [
      button('step', 'Step'),
      button('play', 'Play'),
      button('pause', 'Pause'),
      button('reset', 'Reset replay'),
      button('current', 'Return to current'),
    ]),
    fragment('restore', [button('restore', 'Restore replay')]),
    fragment('templates', [
      select('template', 'template', 'templateHint', 'templates'),
    ]),
    fragment('drafts', [select('draft', 'selectDraft', 'draftId', 'drafts')]),
    fragment('scripttools', [
      button('saveScript', 'Save script'),
      button('run', 'Run backtest', 'run', '', 'running'),
      button('removeScript', 'Remove script'),
    ]),
    fragment('runs', [select('savedRun', 'selectRun', 'runId', 'runs')]),
    fragment('plots', [select('activePlot', 'selectPlot', 'plot', 'plots')]),
    fragment('comparisons', [
      select('compareRun', 'compare', 'compareId', 'comparisons'),
    ]),
  ];
}
export function compileWorkspace(documents = workspaceDocuments()) {
  // The native compiler checks output payload types, action revisions and all document bindings.
  const result = compileApplication({
    application: {
      schema: 'vict.application@3',
      id: 'trading.workspace',
      revision: '1',
      name: 'Trading workspace',
      compatibility: { applicationSchema: 'vict.application@3' },
      composition: {
        navigation: 'sidebar',
        responsive: { navigationAt: 'small' },
      },
      routes: documents.map((doc, i) => ({
        id: doc.id,
        path: i ? '/' + doc.id : '/',
        screenId: doc.id,
      })),
      screens: documents.map((doc) => ({
        id: doc.id,
        title: doc.id,
        uiDocument: { documentId: doc.id, revision: doc.revision },
      })),
      actions,
      resources: resources.map(({ id, revision }) => ({
        resourceId: id,
        revision,
      })),
      views: [],
      forms: [],
      components: [],
    },
    resources,
    contracts: [contract],
    uiDocuments: documents.map((document) => ({ document })),
    uiExtensions: descriptors,
    uiViewFields: viewTypes,
  });
  if (!result.ok)
    throw Error('Workspace declaration: ' + JSON.stringify(result.issues));
  for (const plan of Object.values(result.plan.documentPlans)) {
    const errors = plan.diagnostics.filter((d) => d.severity === 'error');
    if (errors.length)
      throw Error('Workspace binding: ' + JSON.stringify(errors));
  }
  return result.plan;
}
export { resources };
