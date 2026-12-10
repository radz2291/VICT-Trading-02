import {
  BUILTIN_INDICATORS,
  MAX_RUN_BARS,
  canonicalJson,
  createQuickJsScriptRuntime,
  createScriptWorkspace,
  dataRevision,
  readMarketFrame,
  sha256Hex,
} from '@vict-trading/trading-kit';
import { createStorageRecordPort } from '@vict-trading/trading-kit/storage';

const templateSources = Object.freeze({
  ...BUILTIN_INDICATORS,
  RSI: `// Wilder's relative strength index. Supply an integer period of at least 2.
let previous, gain = 0, loss = 0, changes = 0;
function onBar(bar, api) {
  const period = api.input('period', 14);
  if (!Number.isSafeInteger(period) || period < 2) throw Error('RSI period must be an integer of at least 2');
  if (previous !== undefined) {
    const delta = bar.close - previous;
    const up = Math.max(delta, 0), down = Math.max(-delta, 0);
    changes += 1;
    if (changes <= period) {
      gain += up / period;
      loss += down / period;
    } else {
      gain += (up - gain) / period;
      loss += (down - loss) / period;
    }
  }
  previous = bar.close;
  const total = gain + loss;
  api.plot('rsi' + period, changes < period ? null : total === 0 ? 50 : 100 * gain / total);
}`,
  Script: `function onBar(bar, api) {
  api.plot('close', bar.close);
}`,
});

const defaultFill = {
  model: 'next-bar-open',
  spread: 0.1,
  slippage: 0.05,
  commission: 1,
  startingCash: 10000,
};
const fail = (code, message) => ({ ok: false, code, message });
const success = (value) => ({ ok: true, value });
const clone = (value) => structuredClone(value);
const same = (a, b) =>
  !!a &&
  !!b &&
  a.symbol === b.symbol &&
  a.timeframe === b.timeframe &&
  a.baseTimeframe === b.baseTimeframe &&
  a.contextId === b.contextId &&
  a.mode === b.mode &&
  a.asOf === b.asOf;
const runKey = (r) =>
  JSON.stringify([
    r.id,
    r.draftId,
    r.finishedAt,
    r.chartOrigin?.mode,
    r.chartOrigin?.contextId,
  ]);

function differences(a, b) {
  const values = (run) => ({
    source: run.draftRevision,
    inputs: run.inputs,
    range: [run.fromTime, run.toTime],
    fill: run.assumptions.fill,
    runtime: run.assumptions.runtime,
    engine: run.assumptions.engine,
    finalEquity: run.stats?.finalEquity ?? null,
    netProfit: run.stats?.netProfit ?? null,
    tradeCount: run.stats?.tradeCount ?? null,
    maxDrawdown: run.stats?.maxDrawdown ?? null,
  });
  const first = values(a),
    second = values(b);
  const rows = Object.keys(first).map((field) => ({
    field,
    first: first[field],
    second: second[field],
    changed:
      canonicalJson(first[field] ?? null) !==
      canonicalJson(second[field] ?? null),
  }));
  return {
    firstId: a.id,
    secondId: b.id,
    rows,
    changedFields: rows.filter((row) => row.changed).map((row) => row.field),
  };
}

/** Bind one chart instance to its own transient editor and kit-backed script library. */
export function createScriptController({
  workspace,
  storage,
  namespace,
  fill = defaultFill,
  id = () => globalThis.crypto.randomUUID(),
  now = () => Date.now(),
}) {
  if (typeof namespace !== 'string' || !namespace.trim())
    throw TypeError('A script storage namespace is required');
  const library = createScriptWorkspace({
    drafts: createStorageRecordPort(storage, namespace + '.scripts.v1'),
    runs: createStorageRecordPort(storage, namespace + '.runs.v1'),
  });
  const listeners = new Set();
  const origins = new Map();
  const preferenceKey = namespace + '.script-plot.v1';
  let verification = 0;
  let restoring = Promise.resolve();
  let committed = { drafts: [], runs: [] },
    buffer = null,
    dirty = false,
    editorOpen = false;
  let status = 'loading',
    message = '',
    busy = false,
    running = false,
    disposed = false,
    editVersion = 0;
  let selectedKey = null,
    activePlot = '',
    comparison = null,
    lastOverlay = null,
    market = null;

  function chartContext() {
    const frame = workspace.getScriptContext();
    if (
      !frame ||
      !['current', 'replay'].includes(frame.mode) ||
      typeof frame.contextId !== 'string' ||
      !frame.contextId.trim() ||
      !Number.isFinite(frame.asOf)
    )
      return null;
    const { symbol, timeframe, baseTimeframe, mode, asOf, contextId } = frame;
    return { symbol, timeframe, baseTimeframe, mode, asOf, contextId };
  }
  function visibleRuns() {
    if (!market) return [];
    return committed.runs.filter(
      (run) =>
        run.assumptions.symbol === market.symbol &&
        run.timeframe === market.timeframe &&
        (market.mode === 'current' || same(origins.get(runKey(run)), market))
    );
  }
  function picked(items = visibleRuns()) {
    return items.findLast((run) => runKey(run) === selectedKey) ?? null;
  }
  function snapshot() {
    const runs = visibleRuns(),
      selectedRun = picked(runs);
    return clone({
      drafts: committed.drafts,
      selectedDraftId: buffer?.id ?? null,
      buffer,
      dirty,
      editorOpen,
      runs,
      selectedRun,
      activePlot,
      plotNames: Object.keys(selectedRun?.plots ?? {}),
      comparison,
      status,
      message,
      running,
      busy,
      templates: Object.keys(templateSources),
    });
  }
  function notify() {
    if (disposed || listeners.size === 0) return;
    for (const listener of listeners) listener(snapshot());
  }
  function updateOverlay() {
    const run = picked(),
      origin = run && origins.get(runKey(run));
    const values = run?.plots?.[activePlot];
    const plot =
      Array.isArray(values) && values.length === run?.barTimes.length;
    const signals = Object.entries(run?.signals ?? {}).filter(
      ([, series]) =>
        Array.isArray(series) && series.length === run.barTimes.length
    );
    const eligible =
      run?.status === 'succeeded' &&
      same(origin, market) &&
      (plot || signals.length > 0);
    const key = eligible
      ? JSON.stringify([selectedKey, activePlot, market.contextId])
      : null;
    if (key === lastOverlay) return;
    lastOverlay = key; // Set before notifying the chart; setOverlays can synchronously notify us.
    if (!eligible) {
      workspace.setOverlays([]);
      return;
    }
    const shown = new Map(
      workspace.snapshot().frame.bars.map((bar) => [bar.time, bar.close])
    );
    const points = [],
      markers = [];
    for (let i = 0; i < run.barTimes.length; i++) {
      const time = run.barTimes[i];
      if (!shown.has(time)) continue;
      const count = markers.length;
      for (const [name, signal] of signals) {
        if (signal[i] === 1)
          markers.push({ time, shape: 'circle', text: name });
      }
      if (plot)
        points.push({
          time,
          value: Number.isFinite(values[i]) ? values[i] : null,
        });
      else if (count !== markers.length)
        points.push({ time, value: shown.get(time) });
    }
    workspace.setOverlays([
      {
        context: {
          symbol: origin.symbol,
          timeframe: origin.timeframe,
          contextId: origin.contextId,
        },
        spec: {
          id: 'script-' + run.id + '-' + activePlot,
          kind: 'line',
          pane: /^rsi\d+$/i.test(activePlot) ? 'sub' : 'price',
          markersOnly: !plot,
        },
        points,
        markers,
      },
    ]);
  }
  function choose(run, plot) {
    selectedKey = run ? runKey(run) : null;
    activePlot =
      typeof plot === 'string' && Object.hasOwn(run?.plots ?? {}, plot)
        ? plot
        : (Object.keys(run?.plots ?? {})[0] ?? '');
    updateOverlay();
  }
  function rememberChoice() {
    if (!selectedKey || !storage) return;
    try {
      storage.setItem(
        preferenceKey,
        JSON.stringify({ version: 1, runKey: selectedKey, plot: activePlot })
      );
    } catch {
      message = 'Run available. The plot selection could not be saved.';
    }
  }
  function savedChoice() {
    try {
      const value = JSON.parse(storage.getItem(preferenceKey));
      return value?.version === 1 && typeof value.runKey === 'string'
        ? value
        : null;
    } catch {
      return null;
    }
  }
  async function verifyOrigins() {
    const ticket = ++verification;
    const expected = market;
    const frame = workspace.getScriptContext();
    if (!expected || !frame) return;
    const candidates = committed.runs.filter((run) => {
      const origin = run.chartOrigin;
      return (
        origin?.version === 1 &&
        same(origin, expected) &&
        origin.baseTimeframe === frame.baseTimeframe &&
        run.toTime === expected.asOf &&
        run.assumptions?.symbol === expected.symbol &&
        run.timeframe === expected.timeframe &&
        run.identity?.id === run.id
      );
    });
    if (!candidates.length) return;
    const query = {
      source: { bars: frame.sourceBars },
      rules: { symbol: expected.symbol, baseTimeframe: frame.baseTimeframe },
      asOf: expected.asOf,
    };
    const closed = readMarketFrame({
      ...query,
      granularity: frame.baseTimeframe,
    }).bars;
    const revision = await dataRevision(closed);
    const chartBars =
      expected.timeframe === frame.baseTimeframe
        ? closed
        : readMarketFrame({ ...query, granularity: expected.timeframe }).bars;
    const barTimes = new Set(chartBars.map((bar) => bar.time));
    const verified = await Promise.all(
      candidates.map(async (run) => {
        try {
          const pin = JSON.parse(run.identity.canonical);
          const inRange = (time) => time >= run.fromTime && barTimes.has(time);
          return pin.symbol === expected.symbol &&
            pin.timeframe === expected.timeframe &&
            pin.range?.fromTime === run.fromTime &&
            pin.range.toTime === expected.asOf &&
            run.assumptions.baseTimeframe === frame.baseTimeframe &&
            run.barTimes.every(
              (time, index) =>
                inRange(time) && (!index || time > run.barTimes[index - 1])
            ) &&
            (run.trades ?? []).every(
              (trade) =>
                inRange(trade.signalBarTime) && inRange(trade.fillBarTime)
            ) &&
            (run.unfilledOrders ?? []).every((order) =>
              inRange(order.signalBarTime)
            ) &&
            run.chartOrigin.dataRevision === revision &&
            pin.dataRevision === revision &&
            (await sha256Hex(run.identity.canonical)) === run.id
            ? run
            : null;
        } catch {
          return null;
        }
      })
    );
    if (disposed || ticket !== verification || !same(expected, market)) return;
    const eligible = verified.filter(Boolean);
    for (const run of eligible) origins.set(runKey(run), expected);
    const preference = savedChoice();
    if (!selectedKey) {
      const preferred = eligible.findLast(
        (run) => runKey(run) === preference?.runKey
      );
      choose(
        preferred ?? eligible.findLast((run) => run.status === 'succeeded'),
        preferred ? preference.plot : undefined
      );
    } else updateOverlay();
    notify();
  }
  function restorePlots() {
    restoring = verifyOrigins().catch(() => {
      // A failed provenance check leaves the durable record inspectable in current mode.
    });
    return restoring;
  }
  const unsubscribe = workspace.subscribe(() => {
    const next = chartContext();
    if (same(next, market) || (!next && !market)) return;
    origins.clear();
    market = next;
    comparison = null;
    message = '';
    choose(null);
    void restorePlots();
    notify();
  });
  function adopt(draft) {
    buffer = draft ? { ...draft } : null;
    dirty = false;
    editVersion++;
  }
  function reloadCommitted() {
    committed = library.snapshot();
    const liveKeys = new Set(committed.runs.map(runKey));
    for (const key of origins.keys())
      if (!liveKeys.has(key)) origins.delete(key);
  }
  async function saveBuffer() {
    if (!buffer || !dirty) return success();
    const revision = editVersion;
    const draft = { ...buffer, updatedAt: now() };
    const result = await library.saveDraft(draft);
    if (!result.ok) return result;
    reloadCommitted();
    if (revision !== editVersion)
      return fail('DRAFT_CHANGED', 'Newer edits are still unsaved.');
    adopt(draft);
    return success();
  }
  async function perform(label, action) {
    if (disposed) return fail('DISPOSED', 'Script workspace is closed.');
    if (busy) return fail('BUSY', 'A script operation is in progress.');
    busy = true;
    status = label;
    message = '';
    notify();
    let outcome;
    try {
      outcome = await action();
    } catch (error) {
      outcome = fail(
        'SCRIPT_WORKSPACE_ERROR',
        error instanceof Error ? error.message : String(error)
      );
    } finally {
      busy = false;
      running = false;
    }
    status = outcome.ok ? 'ready' : 'failed';
    if (!outcome.ok) message = outcome.message;
    if (!disposed) {
      updateOverlay();
      notify();
    }
    return outcome;
  }
  function syncFailure(code, text) {
    status = 'failed';
    message = text;
    notify();
    return fail(code, text);
  }
  function reload() {
    return perform('loading', async () => {
      verification++;
      const result = await library.load();
      origins.clear();
      reloadCommitted();
      if (!dirty)
        adopt(
          committed.drafts.find((d) => d.id === buffer?.id) ??
            committed.drafts[0]
        );
      choose(null);
      if (result.ok) await restorePlots();
      return result;
    });
  }
  const ready = reload();
  return {
    ready,
    whenPlotsRestored: () => restoring,
    snapshot,
    reload,
    subscribe(fn) {
      if (disposed) return () => {};
      listeners.add(fn);
      fn(snapshot());
      return () => listeners.delete(fn);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      unsubscribe();
      listeners.clear();
      if (lastOverlay !== null) workspace.setOverlays([]);
    },
    add(template = 'Script') {
      return perform('saving', async () => {
        if (!Object.hasOwn(templateSources, template))
          return fail('INVALID_TEMPLATE', 'Unknown script template.');
        const saved = await saveBuffer();
        if (!saved.ok) return saved;
        const used = new Set(committed.drafts.map((d) => d.name));
        let suffix = 1;
        while (used.has(template + ' ' + suffix)) suffix++;
        const draft = {
          id: id(),
          name: template + ' ' + suffix,
          source: templateSources[template],
          builtin: template !== 'Script',
          updatedAt: now(),
        };
        const initialVersion = editVersion;
        const result = await library.saveDraft(draft);
        if (result.ok) {
          reloadCommitted();
          if (initialVersion === editVersion) {
            adopt(draft);
            editorOpen = true;
          }
        }
        return result.ok ? success(draft.id) : result;
      });
    },
    selectDraft(draftId) {
      return perform('saving', async () => {
        const draft = committed.drafts.find((d) => d.id === draftId);
        if (!draft) return fail('NOT_FOUND', 'Draft unavailable.');
        const result = await saveBuffer();
        if (!result.ok) return result;
        adopt(committed.drafts.find((d) => d.id === draftId));
        editorOpen = true;
        return success();
      });
    },
    edit(change) {
      if (disposed) return fail('DISPOSED', 'Script workspace is closed.');
      if (
        !buffer ||
        !change ||
        typeof change !== 'object' ||
        Array.isArray(change) ||
        !Object.keys(change).length ||
        Object.entries(change).some(
          ([k, v]) => !['name', 'source'].includes(k) || typeof v !== 'string'
        )
      ) {
        return syncFailure(
          'INVALID_INPUT',
          'An editable draft and text name or source are required.'
        );
      }
      buffer = { ...buffer, ...change };
      editVersion++;
      dirty = true;
      message = '';
      notify();
      return success();
    },
    save() {
      return perform('saving', saveBuffer);
    },
    hide() {
      return perform('saving', async () => {
        const result = await saveBuffer();
        if (result.ok) editorOpen = false;
        return result;
      });
    },
    open() {
      if (disposed) return fail('DISPOSED', 'Script workspace is closed.');
      editorOpen = true;
      notify();
      return success();
    },
    remove() {
      return perform('saving', async () => {
        if (!buffer) return fail('NOT_FOUND', 'Draft unavailable.');
        const revision = editVersion;
        const result = await library.deleteDraft(buffer.id);
        if (result.ok) {
          reloadCommitted();
          if (revision === editVersion) adopt(committed.drafts[0]);
        }
        return result;
      });
    },
    run({ inputs = {}, rangeBars = 250 } = {}) {
      return perform('running', async () => {
        if (!buffer) return fail('NOT_FOUND', 'Choose a draft before running.');
        let parsed;
        try {
          parsed = typeof inputs === 'string' ? JSON.parse(inputs) : inputs;
        } catch {
          return fail('INVALID_INPUT', 'Inputs must be a JSON object.');
        }
        if (
          !parsed ||
          typeof parsed !== 'object' ||
          Array.isArray(parsed) ||
          !Object.values(parsed).every(
            (v) =>
              typeof v === 'boolean' ||
              typeof v === 'string' ||
              Number.isFinite(v)
          )
        ) {
          return fail(
            'INVALID_INPUT',
            'Input values must be finite numbers, text or booleans.'
          );
        }
        if (
          !Number.isSafeInteger(rangeBars) ||
          rangeBars < 1 ||
          rangeBars > MAX_RUN_BARS
        )
          return fail(
            'INVALID_RANGE',
            'Choose a positive supported bar count.'
          );
        const origin = chartContext();
        if (!origin)
          return fail('NO_MARKET', 'No market context is available.');
        const context = workspace.getScriptContext();
        const rules = {
          symbol: origin.symbol,
          baseTimeframe: context.baseTimeframe,
        };
        const query = {
          source: { bars: context.sourceBars },
          rules,
          asOf: origin.asOf,
        };
        const base = readMarketFrame({
          ...query,
          granularity: context.baseTimeframe,
        });
        const frame = readMarketFrame({
          ...query,
          granularity: origin.timeframe,
        });
        if (!frame.bars.length)
          return fail('NO_COMPLETE_BARS', 'No closed candles in this range.');
        const options = {
          symbol: origin.symbol,
          baseTimeframe: rules.baseTimeframe,
          timeframe: origin.timeframe,
          sourceBars: base.bars,
          fromTime: frame.bars[Math.max(0, frame.bars.length - rangeBars)].time,
          toTime: origin.asOf,
          inputs: { ...parsed },
          fill: { ...fill },
          runtime: createQuickJsScriptRuntime(),
        };
        running = true;
        notify();
        const saved = await saveBuffer();
        if (!saved.ok) return saved;
        const result = await library.runDraft(buffer.id, options, now(), {
          mode: origin.mode,
          contextId: origin.contextId,
        });
        if (!result.ok) return result;
        reloadCommitted();
        const run = result.value;
        origins.set(runKey(run), origin);
        const onOriginalChart = same(origin, market);
        if (!disposed && onOriginalChart) {
          choose(run);
          rememberChoice();
        }
        if (run.status === 'failed')
          return fail(
            run.errorCode ?? 'RUN_FAILED',
            onOriginalChart
              ? (run.errorMessage ?? 'Script failed.')
              : 'Run failed in its original chart context.'
          );
        // A chart switch during the run must not surface an out-of-context result ID.
        return success(onOriginalChart && !disposed ? run.id : undefined);
      });
    },
    selectRun(runId) {
      if (disposed) return fail('DISPOSED', 'Script workspace is closed.');
      const run = visibleRuns().findLast((r) => r.id === runId);
      if (!run)
        return syncFailure(
          'NOT_FOUND',
          'Run unavailable in this chart context.'
        );
      choose(run);
      message = '';
      rememberChoice();
      notify();
      return success();
    },
    selectPlot(name) {
      if (disposed) return fail('DISPOSED', 'Script workspace is closed.');
      if (
        typeof name !== 'string' ||
        !Object.hasOwn(picked()?.plots ?? {}, name)
      )
        return syncFailure('NOT_FOUND', 'Plot unavailable.');
      activePlot = name;
      updateOverlay();
      rememberChoice();
      notify();
      return success();
    },
    compare(firstId, secondId) {
      if (disposed) return fail('DISPOSED', 'Script workspace is closed.');
      const visible = visibleRuns();
      const first = visible.findLast((r) => r.id === firstId),
        second = visible.findLast((r) => r.id === secondId);
      if (!first || !second)
        return syncFailure('NOT_FOUND', 'Choose two available runs.');
      comparison = differences(first, second);
      message = '';
      notify();
      return success(clone(comparison));
    },
  };
}
