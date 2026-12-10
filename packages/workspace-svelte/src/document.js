const abi = 'vict.ui-component-abi@1';
export const chartDescriptor = {
  id: 'vict.trading.chart',
  revision: '1',
  abi,
  events: [abi],
  rendererImplementationId: 'vict.trading.chart.svelte',
  props: [
    { name: 'label', type: 'string', default: 'Price chart' },
    { name: 'pickCandle', type: 'boolean', default: false },
  ],
  outputs: [
    { name: 'drawingIntent', payload: 'string' },
    { name: 'candlePicked', payload: 'string' },
  ],
  styleTargets: ['root', 'plot'],
};

/** Reuse within a canonical UI document. Supply native action or local-state output bindings. */
export function chartNode(id, label, drawingIntent, selection) {
  return {
    id,
    kind: 'component',
    definitionId: chartDescriptor.id,
    revision: chartDescriptor.revision,
    props: {
      label: { type: 'literal', value: label },
      ...(selection && { pickCandle: selection.enabled }),
    },
    outputs: {
      ...(drawingIntent && { drawingIntent }),
      ...(selection && { candlePicked: selection.output }),
    },
  };
}

export function drawingButton(id, label, actionId, input = {}, disabled) {
  return {
    id,
    kind: 'component',
    definitionId: 'vict.catalog.button',
    revision: '1',
    props: {
      label: { type: 'literal', value: label },
      ...(disabled ? { disabled } : {}),
    },
    outputs: { press: { invokeAction: { actionId, input } } },
  };
}
