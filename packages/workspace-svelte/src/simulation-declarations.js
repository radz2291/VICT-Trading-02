// Native action names and permissions are distinct for both account modes.
export const simulationActions = {
  step: { label: 'Advance candle', permission: 'advance' },
  order: { label: 'Submit simulated order', permission: 'trade' },
  take: { label: 'Take opportunity', permission: 'trade' },
  decline: { label: 'Decline opportunity', permission: 'decide' },
  missed: { label: 'Record missed opportunity', permission: 'decide' },
  note: { label: 'Save observation', permission: 'note' },
  rule: { label: 'Run mechanical rule', permission: 'rule' },
  saverule: { label: 'Save rule', permission: 'rule' },
  new: { label: 'Start new session', permission: 'finish' },
  session: { label: 'Open session', permission: 'read' },
  retry: { label: 'Retry pending command', permission: 'retry' },
  finish: { label: 'Finish session', permission: 'finish' },
};
export const modes = ['replay', 'paper'];
export const commandName = (mode, op) => 'sim.' + mode + '.' + op;
export const packetKey = (mode, op) => 'sim' + mode + op;
export const simulationPermissions = { simulation: 'simulation.inspect' };
for (const mode of modes) {
  simulationPermissions[commandName(mode, 'open')] =
    'simulation.' + mode + '.read';
  for (const [op, definition] of Object.entries(simulationActions))
    simulationPermissions[commandName(mode, op)] =
      'simulation.' + mode + '.' + definition.permission;
}
export function simulationDocuments({
  fragment,
  binding,
  actionId,
  drawButton,
  chartNode,
  literal,
}) {
  const documents = [
    fragment(
      'simulationmode',
      modes.map((mode) => ({
        id: 'open' + mode,
        kind: 'component',
        definitionId: 'vict.catalog.toggle',
        revision: '1',
        props: {
          label: literal(
            mode === 'replay' ? 'Replay simulation' : 'Paper simulation',
          ),
          pressed: binding(mode + 'selected', 'boolean'),
          disabled: binding(mode + 'unavailable', 'boolean'),
        },
        outputs: {
          pressedChange: {
            invokeAction: {
              actionId: actionId(commandName(mode, 'open')),
              input: { value: literal('') },
            },
          },
        },
      })),
    ),
    fragment('simulationchart', [
      chartNode('simulationcandles', 'Simulation candles'),
    ]),
  ];
  for (const mode of modes) {
    for (const [region, ops] of Object.entries({
      clock: ['step'],
      order: ['order'],
      opportunity: ['take', 'decline'],
      expired: ['missed'],
      observation: ['note'],
      rule: ['saverule', 'rule'],
      new: ['new'],
      session: ['session'],
      retry: ['retry'],
      finish: ['finish'],
    })) {
      documents.push(
        fragment(
          mode + region,
          ops.map((op) =>
            drawButton(
              op,
              simulationActions[op].label,
              actionId(commandName(mode, op)),
              { value: binding(packetKey(mode, op), 'string') },
              binding(packetKey(mode, op) + 'disabled', 'boolean'),
            ),
          ),
        ),
      );
    }
  }
  return documents;
}
