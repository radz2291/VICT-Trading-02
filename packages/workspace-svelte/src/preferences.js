import { sameChartContext } from './view.js';

function viewportKey(frame) {
  const [source, mode] = JSON.parse(frame.contextId);
  return JSON.stringify([frame.symbol, frame.timeframe, source, mode]);
}
const validRange = (range) =>
  Number.isFinite(range?.from) && Number.isFinite(range?.to) && range.from < range.to;

export function createWorkspacePreferences({ storage, namespace, theme, layout }) {
  const key = namespace + ':view-v1';
  const defaults = { theme: theme ?? 'light', layout: layout ?? 'side', viewports: {} };

  function read() {
    const raw = storage.getItem(key);
    if (raw === null) return defaults;
    const saved = JSON.parse(raw);
    if (!['light', 'dark'].includes(saved?.theme) ||
        !['side', 'below'].includes(saved?.layout) ||
        !saved.viewports || typeof saved.viewports !== 'object' || Array.isArray(saved.viewports))
      throw Error('Saved workspace appearance could not be read.');
    return saved;
  }

  return {
    appearance() {
      try {
        const { theme, layout } = read();
        return { theme, layout };
      } catch {
        return { ...defaults, message: 'Saved workspace appearance could not be read.' };
      }
    },
    setAppearance(field, value) {
      try {
        const saved = read();
        storage.setItem(key, JSON.stringify({ ...saved, [field]: value }));
        return { ok: true };
      } catch {
        return { ok: false, code: 'WRITE_FAILED', message: 'Workspace appearance could not be saved.' };
      }
    },
    viewport(frame) {
      try {
        const link = read().viewports[viewportKey(frame)];
        return sameChartContext(frame, link) && validRange(link.range) ? link : null;
      } catch {
        return null;
      }
    },
    saveViewport(link) {
      if (!validRange(link.range)) return;
      try {
        const saved = read();
        const slot = viewportKey(link);
        const previous = saved.viewports[slot];
        if (sameChartContext(previous, link) &&
            previous.range?.from === link.range.from && previous.range?.to === link.range.to) return;
        storage.setItem(key, JSON.stringify({ ...saved, viewports: { ...saved.viewports, [slot]: link } }));
      } catch {
        // Keep the live viewport usable on storage failure.
      }
    },
  };
}
