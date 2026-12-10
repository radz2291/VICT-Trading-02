import { writable } from 'svelte/store';

export const chartScope = Symbol('VICT trading chart view');
export const chartPreferencesScope = Symbol('VICT trading chart preferences');

export function sameChartContext(a, b) {
  return (
    !!a &&
    !!b &&
    typeof a.symbol === 'string' &&
    a.symbol.length > 0 &&
    typeof a.timeframe === 'string' &&
    a.timeframe.length > 0 &&
    typeof a.contextId === 'string' &&
    a.contextId.length > 0 &&
    a.symbol === b.symbol &&
    a.timeframe === b.timeframe &&
    a.contextId === b.contextId
  );
}

/** Frame subscribers own their mount. There are no shared chart controllers or data providers. */
export function createChartView(initialFrame) {
  function validateFrame(frame) {
    if (!sameChartContext(frame, frame) || !Array.isArray(frame.bars)) {
      throw TypeError(
        'A chart frame requires symbol, timeframe, contextId and bars'
      );
    }
  }
  validateFrame(initialFrame);
  const state = writable(initialFrame);
  let active;
  return {
    subscribe: state.subscribe,
    setFrame(frame) {
      validateFrame(frame);
      state.set(frame);
    },
    attach(controller, frame) {
      if (active)
        throw Error(
          'A chart view is already mounted. Create a separate view for each chart.'
        );
      const mount = { controller, frame };
      active = mount;
      return () => {
        if (active === mount) active = undefined;
      };
    },
    captureLink() {
      if (!active) return null;
      const { symbol, timeframe, contextId } = active.frame();
      return {
        version: 1,
        symbol,
        timeframe,
        contextId,
        range: active.controller.visibleRange(),
      };
    },
    restoreLink(link) {
      if (
        !active ||
        link?.version !== 1 ||
        !sameChartContext(link, active.frame())
      )
        return false;
      const { range } = link;
      if (
        !range ||
        !Number.isFinite(range.from) ||
        !Number.isFinite(range.to) ||
        range.from >= range.to
      )
        return false;
      const { bars } = active.frame();
      if (
        !bars.length ||
        Math.max(range.from, bars[0].time) >= Math.min(range.to, bars.at(-1).time)
      )
        return false;
      active.controller.setVisibleRange({
        from: Math.max(range.from, bars[0].time),
        to: Math.min(range.to, bars.at(-1).time),
      });
      return true;
    },
  };
}

/** Accept only an intent for the displayed context. The caller supplies the authorized DrawingWorkspace. */
export function applyDrawingIntent(workspace, frame, encoded) {
  const invalid = (message) => ({ ok: false, code: 'INVALID_INPUT', message });
  if (typeof encoded !== 'string')
    return invalid('Expected a serialized chart intent');
  let intent;
  try {
    intent = JSON.parse(encoded);
  } catch {
    return invalid('Invalid chart intent');
  }
  if (!sameChartContext(intent, frame))
    return invalid('Chart context has changed');
  const exists = frame.levels?.some(
    (level) =>
      level.id === intent.id && (!level.symbol || level.symbol === frame.symbol)
  );
  switch (intent.kind) {
    case 'create':
      if (!Number.isFinite(intent.price) || !frame.bars.length)
        return invalid('A plotted price is required');
      return workspace.create({ price: intent.price, symbol: frame.symbol });
    case 'move':
      if (!exists || !Number.isFinite(intent.price))
        return invalid('Expected a visible level and finite price');
      return workspace.move(intent.id, intent.price);
    case 'select':
      if (!exists) return invalid('The level is outside the active chart');
      workspace.select(intent.id);
      return { ok: true, id: intent.id };
    case 'edit':
      if (
        !exists ||
        !Number.isFinite(intent.price) ||
        (intent.note !== undefined && typeof intent.note !== 'string')
      )
        return invalid(
          'Expected a visible level, finite price and optional text note'
        );
      return workspace.edit(intent.id, {
        price: intent.price,
        note: intent.note,
      });
    case 'remove':
      if (!exists) return invalid('The level is outside the active chart');
      return workspace.remove(intent.id);
    default:
      return invalid('Unknown chart intent');
  }
}
