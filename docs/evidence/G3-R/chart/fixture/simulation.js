import { DrawingWorkspace } from '@vict-trading/chart-workspace';
import {
  applyDrawingIntent,
  createChartView,
} from '@vict-trading/workspace-svelte';

const start = 1_700_000_000;
export function makeModel(symbol, base, precision) {
  const step = 10 ** -precision;
  const bars = Array.from({ length: 90 }, (_, index) => {
    const mid = base + index * step;
    return {
      time: start + 900 * index,
      open: mid,
      high: mid + 3 * step,
      low: mid - step,
      close: mid + step,
    };
  });
  const context = { symbol, timeframe: '15m', contextId: 'synthetic-current' };
  let frame = {
    ...context,
    bars,
    levels: [],
    presentation: { precision, minMove: step },
    overlays: [
      {
        context,
        spec: {
          id: 'study',
          kind: 'line',
          pane: 'price',
          color: '#ed00fa',
          lineWidth: 3,
        },
        points: bars.map((b) => ({ time: b.time, value: b.high + 8 * step })),
        markers: [{ time: bars[5].time, shape: 'circle' }],
      },
    ],
  };
  const view = createChartView(frame);
  let records = [];
  const workspace = new DrawingWorkspace({
    async apply(op) {
      if (op.type === 'save') records = [...records, op.level];
      if (op.type === 'update')
        records = records.map((row) =>
          row.id === op.id ? { ...row, price: op.price, note: op.note } : row
        );
      if (op.type === 'delete')
        records = records.filter((row) => row.id !== op.id);
      workspace.acknowledgeRead(records, frame.symbol);
      return { ok: true };
    },
  });
  workspace.acknowledgeRead(records, symbol);
  function refresh(patch) {
    frame = {
      ...frame,
      ...patch,
      levels: workspace.levels(),
      selectedId: workspace.selectedId,
    };
    view.setFrame(frame);
  }
  workspace.subscribe(() => refresh({}));
  function intent(kind, fields) {
    return JSON.stringify({ ...context, kind, ...fields });
  }
  return {
    view,
    bars,
    context,
    get records() {
      return records;
    },
    refresh,
    workspace,
    intent,
    async dispatch(id, input) {
      if (id !== 'draw') throw Error('Unknown declared action');
      const encoded =
        input.intent === 'last-close'
          ? intent('create', { price: bars.at(-1).close })
          : input.intent;
      return applyDrawingIntent(workspace, frame, encoded);
    },
  };
}
