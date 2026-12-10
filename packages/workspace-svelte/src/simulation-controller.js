import {
  TF_SECONDS,
  createQuickJsScriptRuntime,
  dataRevision,
  readMarketFrame,
} from '@vict-trading/trading-kit';
import {
  createDecisionEvidenceStore,
  decisionEvidenceKey,
} from '@vict-trading/trading-kit/decision-evidence';
import { createSimulation } from '@vict-trading/trading-kit/simulation';
import { createStorageRecordPort } from '@vict-trading/trading-kit/storage';
import { createChartView } from './view.js';

const modes = ['replay', 'paper'];
const detector = Object.freeze({
  id: 'fixture-candle-direction',
  revision: '1',
});
const defaultFill = Object.freeze({
  model: 'next-bar-open',
  spread: 0.1,
  slippage: 0.05,
  commission: 1,
  startingCash: 10_000,
});
const fail = (code, message) => ({ ok: false, code, message });
const ok = () => ({ ok: true });

function fixtureOpportunity(scope, bar, seconds) {
  if (!bar || bar.close === bar.open) return null;
  const detectedAt = bar.time + seconds;
  return {
    evidence: {
      id: JSON.stringify([
        detector.id,
        detector.revision,
        scope.sourceRevision,
        detectedAt,
      ]),
      scope,
      detector,
      detectedAt,
      expiresAt: detectedAt + seconds,
    },
    side: bar.close > bar.open ? 'buy' : 'sell',
  };
}

function readOpportunities(state, bars, decisions) {
  if (state.finished) return { active: null, expired: null };
  const seconds = TF_SECONDS[state.scope.timeframe];
  const resolved = new Set(
    decisions.flatMap((item) => (item.opportunity ? [item.opportunity.id] : []))
  );
  let active = null;
  let expired = null;
  for (let i = bars.length - 1; i >= 0; i--) {
    const candidate = fixtureOpportunity(state.scope, bars[i], seconds);
    if (!candidate || resolved.has(candidate.evidence.id)) continue;
    if (candidate.evidence.detectedAt === state.asOf) {
      active = candidate;
    } else if (candidate.evidence.expiresAt <= state.asOf) {
      expired = candidate;
      break;
    }
  }
  return { active, expired };
}

function levelsFor(state) {
  const pending = state.orders.find((order) => order.status === 'pending');
  const pendingBracket =
    pending && (pending.stop !== undefined || pending.target !== undefined);
  const bracket = pendingBracket ? pending : state.protection;
  if (!bracket) return [];
  const prefix = pendingBracket ? 'Pending ' : '';
  const id = pendingBracket ? pending.id : state.protection.orderId;
  return [
    { id: id + ':stop', price: bracket.stop, note: prefix + 'Stop' },
    { id: id + ':target', price: bracket.target, note: prefix + 'Target' },
  ].filter((item) => Number.isFinite(item.price));
}

function overlaysFor(state, context, bars) {
  const admissions = state.orders.map((order) => ({
    time: order.signalBarTime,
    shape: 'circle',
    text: order.status === 'unfilled' ? 'Unfilled' : 'Order queued',
  }));
  const fills = state.fills.map((fill) => ({
    time: fill.fillBarTime,
    shape: fill.side === 'buy' ? 'arrowUp' : 'arrowDown',
    text: fill.reason === 'entry' ? 'Entry fill' : fill.reason,
  }));
  // The renderer reads only overlay points/markers on candles in this frame.
  const markers = [...admissions, ...fills].sort(
    (left, right) => left.time - right.time
  );
  if (!markers.length) return [];
  const markerTimes = new Set(markers.map(({ time }) => time));
  const fillPrices = new Map(
    state.fills.map(({ fillBarTime, fillPrice }) => [fillBarTime, fillPrice])
  );
  const points = bars.map(({ time, close }) => ({
    time,
    value: markerTimes.has(time) ? (fillPrices.get(time) ?? close) : null,
  }));
  return [
    {
      context,
      spec: { id: 'simulation-execution', kind: 'line', pane: 'price' },
      points,
      markers,
    },
  ];
}

function userOpportunity(candidate) {
  return candidate ? { ...candidate.evidence, side: candidate.side } : null;
}

export function createSimulationController({
  instrument,
  storage,
  namespace,
  initialMode = 'replay',
  timeframe = '15m',
  replayStart,
  paperStart,
  fill = defaultFill,
  runtime = createQuickJsScriptRuntime(),
  id = () => globalThis.crypto.randomUUID(),
}) {
  const { symbol, sourceId, precision, minMove } = instrument ?? {};
  const baseTimeframe = instrument?.baseTimeframe ?? '15m';
  if (
    !symbol ||
    !sourceId ||
    !namespace ||
    !storage ||
    !modes.includes(initialMode) ||
    !Object.hasOwn(TF_SECONDS, baseTimeframe) ||
    !Object.hasOwn(TF_SECONDS, timeframe) ||
    TF_SECONDS[baseTimeframe] > TF_SECONDS[timeframe] ||
    !Array.isArray(instrument?.bars) ||
    !instrument.bars.length
  ) {
    throw new TypeError(
      'Simulation requires scoped fixture data and reusable browser storage'
    );
  }
  const sourceBars = instrument.bars.map(
    ({ time, open, high, low, close }) => ({ time, open, high, low, close })
  );
  // Separate metadata pins the bound clock for a reload even when another G3
  // replay cursor moved since first opening this simulation panel.
  const assumptions = { ...fill };
  const marketAt = (asOf) =>
    readMarketFrame({
      source: { bars: sourceBars },
      rules: { symbol, baseTimeframe },
      asOf,
      granularity: timeframe,
    });
  const first = sourceBars[0].time + TF_SECONDS[baseTimeframe];
  const horizon = sourceBars.at(-1).time + TF_SECONDS[baseTimeframe];
  const closes = marketAt(horizon).bars.map(
    (bar) => bar.time + TF_SECONDS[timeframe]
  );
  if (!closes.length)
    throw new TypeError(
      'Simulation fixture has no complete candles at this timeframe'
    );

  const modesState = new Map();
  const listeners = new Set();
  let mode = initialMode;
  let revision;
  let disposed = false;
  let pendingQueue = Promise.resolve();
  let snapshot;
  let chartProblem = null;
  let publishingFrame = false;
  const emptyFrame = {
    symbol,
    timeframe,
    contextId: 'simulation-loading',
    bars: [],
  };
  let publishedFrame = emptyFrame;
  const chartView = createChartView(emptyFrame);

  function presentationFailure(code, description, error) {
    const detail = error instanceof Error ? error.message : '';
    return { code, message: detail ? description + ' ' + detail : description };
  }

  function notify(listener) {
    try {
      listener(structuredClone(snapshot));
    } catch (error) {
      snapshot.presentationProblem ??= presentationFailure(
        'SIMULATION_OBSERVER_FAILED',
        'Simulation status could not be shown.',
        error
      );
    }
  }

  function reportChartFailure(error) {
    chartProblem = presentationFailure(
      'SIMULATION_CHART_RENDER_FAILED',
      'Simulation chart could not update.',
      error
    );
    if (!publishingFrame && !disposed) {
      snapshot = { ...snapshot, presentationProblem: chartProblem };
      for (const listener of listeners) notify(listener);
    }
  }

  const view = {
    ...chartView,
    subscribe(listener) {
      // A throwing callback would interrupt Svelte's writable subscriber queue.
      return chartView.subscribe((frame) => {
        try {
          listener(frame);
        } catch (error) {
          reportChartFailure(error);
        }
      });
    },
  };

  function chartFrame(market, state) {
    // Reads return new objects even when the journal bytes are unchanged.
    const key = JSON.stringify([
      state.executionId,
      state.asOf,
      state.orders,
      state.fills,
      state.protection,
    ]);
    if (market.renderKey !== key) {
      const bars = marketAt(state.asOf).bars;
      const context = {
        symbol,
        timeframe,
        contextId: JSON.stringify([
          'simulation',
          state.executionId,
          state.asOf,
        ]),
      };
      market.renderKey = key;
      market.frame = {
        ...context,
        bars,
        presentation: { precision, minMove },
        levels: levelsFor(state),
        overlays: overlaysFor(state, context, bars),
      };
    }
    return market.frame;
  }

  function render(status, problem) {
    const market = modesState.get(mode);
    const saved = market?.saved;
    let frame = emptyFrame;
    let activeOpportunity = null;
    let expiredOpportunity = null;
    let canSubmit = false;
    if (saved) {
      const state = saved.state;
      frame = chartFrame(market, state);
      const { active, expired } = readOpportunities(
        state,
        frame.bars,
        saved.decisions
      );
      activeOpportunity = userOpportunity(active);
      expiredOpportunity = userOpportunity(expired);
      const last = frame.bars.at(-1);
      canSubmit =
        !state.finished &&
        !saved.pending &&
        !state.orders.some((order) => order.status === 'pending') &&
        !!last &&
        last.time + TF_SECONDS[timeframe] === state.asOf;
    }
    if (!disposed && frame !== publishedFrame) {
      publishedFrame = frame;
      chartProblem = null;
      publishingFrame = true;
      try {
        chartView.setFrame(frame);
      } catch (error) {
        reportChartFailure(error);
      } finally {
        publishingFrame = false;
      }
    }
    snapshot = {
      mode,
      status,
      message: problem?.message ?? '',
      code: problem?.code ?? null,
      presentationProblem: chartProblem,
      state: saved?.state ?? null,
      decisions: saved?.decisions ?? [],
      receipts: saved?.receipts ?? [],
      pending: saved?.pending ?? null,
      frame,
      opportunity: activeOpportunity,
      expiredOpportunity,
      canSubmit,
      canAdvance:
        !!saved &&
        !saved.pending &&
        !saved.state.finished &&
        closes.some((close) => close > saved.state.asOf),
      canFinish: !!saved && !saved.pending && !saved.state.finished,
      horizon,
    };
    if (disposed) return;
    for (const listener of listeners) notify(listener);
  }

  async function load(market) {
    const result = await market.store.load();
    if (result.ok) market.saved = result.value;
    return result;
  }

  function establishStart(key, requested) {
    const metadata = createStorageRecordPort(storage, key + ':start');
    let raw = metadata.read();
    if (raw === null) {
      if (storage.getItem(key) !== null) {
        throw new Error(
          'Simulation start metadata is missing; stored decisions were preserved'
        );
      }
      raw = JSON.stringify({
        version: 1,
        start: requested,
        horizon,
        fill: assumptions,
      });
      if (!metadata.compareAndSwap(null, raw)) raw = metadata.read();
    }
    const saved = JSON.parse(raw);
    if (
      saved?.version !== 1 ||
      !Number.isSafeInteger(saved.start) ||
      saved.start < first ||
      saved.start > horizon ||
      saved.horizon !== horizon
    ) {
      throw new Error(
        'Simulation start metadata is incompatible; stored decisions were preserved'
      );
    }
    return saved;
  }

  function createMarket(kind, sourceRevision) {
    const scope = {
      mode: kind,
      accountId: JSON.stringify([namespace, 'fixture-account', kind]),
      streamId: JSON.stringify([
        namespace,
        kind,
        symbol,
        timeframe,
        sourceId,
        sourceRevision,
      ]),
      symbol,
      timeframe,
      baseTimeframe,
      sourceId,
      sourceRevision,
    };
    const key = decisionEvidenceKey(namespace, scope);
    const requested =
      kind === 'replay'
        ? (replayStart ?? closes[0])
        : (paperStart ?? closes[Math.max(0, closes.length - 12)]);
    if (
      !Number.isSafeInteger(requested) ||
      requested < first ||
      requested > horizon
    ) {
      throw new Error(
        'Requested simulated clock falls outside the loaded fixture'
      );
    }
    const pinned = establishStart(key, requested);
    const engine = createSimulation({
      scope,
      sourceBars,
      horizon,
      start: pinned.start,
      fill: pinned.fill,
    });
    return {
      store: createDecisionEvidenceStore({
        port: createStorageRecordPort(storage, key),
        initialState: engine.initialState(),
        capture: (state) => ({ bars: marketAt(state.asOf).bars }),
        apply: (state, command) =>
          command.kind === 'rule'
            ? engine.applyRuleCommand(state, command, runtime)
            : engine.apply(state, command),
        verifyOpportunity(opportunity, context) {
          const signal = context.bars.find(
            (bar) => bar.time + TF_SECONDS[timeframe] === opportunity.detectedAt
          );
          const expected = fixtureOpportunity(
            context.scope,
            signal,
            TF_SECONDS[timeframe]
          )?.evidence;
          return (
            expected?.id === opportunity.id &&
            expected.expiresAt === opportunity.expiresAt &&
            opportunity.detector.id === detector.id &&
            opportunity.detector.revision === detector.revision
          );
        },
      }),
      saved: null,
      problem: null,
    };
  }

  async function openMode(kind) {
    try {
      const existing = modesState.get(kind);
      if (!revision)
        return fail('SIMULATION_LOAD_FAILED', 'Could not pin the fixture');
      const market = existing?.store ? existing : createMarket(kind, revision);
      modesState.set(kind, market);
      const outcome = await load(market);
      market.problem = outcome.ok ? null : outcome;
      return outcome.ok ? ok() : outcome;
    } catch (error) {
      const problem = fail(
        'SIMULATION_LOAD_FAILED',
        error instanceof Error ? error.message : 'Could not open simulation'
      );
      modesState.set(kind, { problem });
      return problem;
    }
  }

  render('loading');
  const ready = (async () => {
    try {
      revision = await dataRevision(sourceBars);
    } catch {
      const problem = fail(
        'SIMULATION_LOAD_FAILED',
        'Could not pin the fixture'
      );
      render('failed', problem);
      return problem;
    }
    if (disposed)
      return fail('SIMULATION_CLOSED', 'Simulation view was closed');
    const outcome = await openMode(mode);
    render(outcome.ok ? 'ready' : 'failed', outcome.ok ? null : outcome);
    return outcome;
  })();

  function enqueue(job) {
    const result = pendingQueue.then(async () => {
      if (disposed)
        return fail('SIMULATION_CLOSED', 'Simulation view was closed');
      await ready;
      if (disposed)
        return fail('SIMULATION_CLOSED', 'Simulation view was closed');
      try {
        return await job();
      } catch (error) {
        const problem = fail(
          'SIMULATION_ACTION_FAILED',
          error instanceof Error ? error.message : 'Simulation command failed'
        );
        render('failed', problem);
        return problem;
      }
    });
    pendingQueue = result.catch(() => {});
    return result;
  }

  function inScope(action) {
    const expectedMode = mode;
    const expectedClock = snapshot.state?.asOf;
    const expectedExecution = snapshot.state?.executionId;
    return enqueue(async () => {
      const market = modesState.get(mode);
      if (mode !== expectedMode)
        return fail(
          'SIMULATION_SCOPE_CHANGED',
          'The visible simulation mode changed'
        );
      if (!market?.store) {
        return (
          market?.problem ??
          fail('SIMULATION_UNAVAILABLE', 'The simulation is unavailable')
        );
      }
      const current = await load(market);
      if (!current.ok) {
        render('failed', current);
        return current;
      }
      const { state } = market.saved;
      if (
        expectedClock !== state.asOf ||
        expectedExecution !== state.executionId
      ) {
        const result = fail(
          'SIMULATION_CLOCK_CHANGED',
          'The committed simulation clock changed; review it before acting'
        );
        render('failed', result);
        return result;
      }
      render('saving');
      const result = await action(market);
      const after = await load(market);
      const shown = after.ok ? result : after;
      render(shown.ok ? 'ready' : 'failed', shown.ok ? null : shown);
      return shown;
    });
  }

  function opportunityAt(market) {
    const { state, decisions } = market.saved;
    return readOpportunities(state, marketAt(state.asOf).bars, decisions);
  }

  function takeEvidence(market, order) {
    const { active } = opportunityAt(market);
    return active?.side === order.side
      ? { kind: 'taken', opportunity: active.evidence }
      : { kind: 'taken' };
  }

  function header({ saved }, kind, clock = saved.state.asOf) {
    return { id: id(), kind, clock, scope: saved.state.scope };
  }

  return {
    view,
    ready,
    snapshot: () => structuredClone(snapshot),
    subscribe(listener) {
      listeners.add(listener);
      notify(listener);
      return () => listeners.delete(listener);
    },
    setMode(next) {
      return enqueue(async () => {
        if (!modes.includes(next))
          return fail(
            'SIMULATION_SCOPE_INVALID',
            'Choose simulated replay or paper'
          );
        mode = next;
        const outcome = await openMode(mode);
        render(outcome.ok ? 'ready' : 'failed', outcome.ok ? null : outcome);
        return outcome;
      });
    },
    take(input) {
      const order = input && structuredClone(input);
      return inScope((market) => {
        if (!order) return fail('INVALID_ORDER', 'Enter a side and quantity');
        return market.store.execute(
          { ...header(market, 'submit'), order },
          takeEvidence(market, order)
        );
      });
    },
    decline() {
      return inScope((market) => {
        const { active } = opportunityAt(market);
        return active
          ? market.store.record(id(), {
              kind: 'declined',
              opportunity: active.evidence,
            })
          : fail(
              'OPPORTUNITY_UNAVAILABLE',
              'There is no active detected opportunity'
            );
      });
    },
    missed() {
      return inScope((market) => {
        const { expired } = opportunityAt(market);
        return expired
          ? market.store.record(id(), {
              kind: 'missed',
              opportunity: expired.evidence,
            })
          : fail(
              'OPPORTUNITY_UNAVAILABLE',
              'There is no expired detected opportunity'
            );
      });
    },
    note(note) {
      return inScope((market) =>
        market.store.record(id(), { kind: 'manual-note', note })
      );
    },
    runRule(request) {
      const { scriptSource, inputs } = structuredClone(request ?? {});
      return inScope((market) =>
        market.store.execute({
          ...header(market, 'rule'),
          scriptSource,
          inputs,
          runtime: { kind: runtime.kind, version: runtime.version },
        })
      );
    },
    advance() {
      return inScope((market) => {
        const next = closes.find((close) => close > market.saved.state.asOf);
        return next === undefined
          ? fail('SIMULATION_END', 'Reached the last complete fixture candle')
          : market.store.execute(header(market, 'advance', next));
      });
    },
    finish() {
      return inScope((market) =>
        market.store.execute(header(market, 'finish', horizon))
      );
    },
    retryPending() {
      return inScope((market) => {
        const command = market.saved.pending?.command;
        return command
          ? market.store.execute(
              command,
              command.kind === 'submit'
                ? takeEvidence(market, command.order)
                : undefined
            )
          : fail(
              'SIMULATION_NO_PENDING',
              'There is no interrupted command to retry'
            );
      });
    },
    dispose() {
      disposed = true;
      listeners.clear();
    },
  };
}
