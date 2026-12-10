import { DrawingWorkspace, isPriceLevel } from '@vict-trading/chart-workspace';
import {
  createReplayClock,
  readMarketFrame,
  ReplaySession,
  TF_SECONDS,
} from '@vict-trading/trading-kit';
import {
  createStorageRecordPort,
  createStorageReplayPort,
} from '@vict-trading/trading-kit/storage';
import {
  applyDrawingIntent,
  createChartView,
  sameChartContext,
} from './view.js';

const ok = () => ({ ok: true });
const refused = (code, message) => ({ ok: false, code, message });
const validTimeframe = (value) =>
  typeof value === 'string' && Object.hasOwn(TF_SECONDS, value);
const failure = (code, message) => Object.assign(new Error(message), { code });

/** Application data and authority enter through the consumer. This controller owns a single workspace lifetime. */
export function createWorkspaceController({
  instruments,
  initialSymbol = instruments[0]?.symbol,
  initialTimeframe = '15m',
  storage,
  namespace,
  scheduler = globalThis,
  playbackMs = 600,
}) {
  if (
    !namespace ||
    !storage ||
    !validTimeframe(initialTimeframe) ||
    !(playbackMs > 0)
  )
    throw TypeError('Invalid workspace configuration');
  const markets = new Map(instruments.map((item) => [item.symbol, item]));
  if (!markets.has(initialSymbol) || markets.size !== instruments.length)
    throw TypeError('Expected distinct configured instruments');
  for (const item of markets.values()) {
    if (
      !item.symbol ||
      !item.sourceId ||
      !Array.isArray(item.bars) ||
      !validTimeframe(item.baseTimeframe ?? '15m')
    ) {
      throw TypeError(
        'An instrument requires a symbol, immutable sourceId, supported base timeframe and bars'
      );
    }
  }
  const recordPort = createStorageRecordPort(
    storage,
    JSON.stringify([namespace, 'workspace', 1])
  );
  const fresh = () => ({
    version: 1,
    symbol: initialSymbol,
    timeframe: initialTimeframe,
    levels: [],
  });
  let saved = fresh(),
    savedBytes,
    replay,
    mode = 'current',
    replaySelection = null;
  let loaded = false,
    disposed = false,
    transport = false,
    timer,
    queue = Promise.resolve(),
    overlays = [];
  let state, frame, marketResult, marketKey, replayDrawings;
  let completedOpens = new Set();
  const listeners = new Set();
  const instrument = () => markets.get(saved.symbol);
  const baseTimeframe = (item = instrument()) => item.baseTimeframe ?? '15m';
  const firstClose = (item) =>
    item.bars.length
      ? item.bars[0].time + TF_SECONDS[baseTimeframe(item)]
      : null;
  const horizon = (item) =>
    item.bars.length
      ? item.bars.at(-1).time + TF_SECONDS[baseTimeframe(item)]
      : null;
  const blank = () => ({
    symbol: saved.symbol,
    timeframe: saved.timeframe,
    contextId: 'unavailable',
    bars: [],
    levels: [],
    selectedId: null,
    overlays: [],
  });
  const view = createChartView(blank());

  function parseRecord(raw) {
    if (raw === null) return fresh();
    const data = JSON.parse(raw);
    if (
      !data ||
      data.version !== 1 ||
      !markets.has(data.symbol) ||
      !validTimeframe(data.timeframe) ||
      TF_SECONDS[data.timeframe] <
        TF_SECONDS[baseTimeframe(markets.get(data.symbol))] ||
      !Array.isArray(data.levels) ||
      !data.levels.every(
        (level) => isPriceLevel(level) && markets.has(level.symbol)
      ) ||
      new Set(data.levels.map((level) => level.id)).size !== data.levels.length
    )
      throw Error('Invalid saved workspace');
    return data;
  }
  function verifyRecord() {
    let bytes;
    try {
      bytes = recordPort.read();
    } catch {
      throw failure('READ_FAILED', 'Cannot read the saved workspace');
    }
    if (bytes !== savedBytes)
      throw failure(
        'STALE_RECORD',
        'Saved workspace changed. Reopen it before editing.'
      );
  }
  function persist(next) {
    verifyRecord();
    const bytes = JSON.stringify(next);
    try {
      if (!recordPort.compareAndSwap(savedBytes, bytes))
        throw failure(
          'STALE_RECORD',
          'Saved workspace changed during the write'
        );
    } catch (error) {
      throw failure(error.code ?? 'WRITE_REFUSED', error.message);
    }
    savedBytes = bytes;
    saved = next;
    drawings.acknowledgeRead(saved.levels, saved.symbol);
  }
  const drawings = new DrawingWorkspace({
    async apply(op) {
      const id = op.type === 'save' ? op.level.id : op.id;
      const old = saved.levels.find((level) => level.id === id);
      let next;
      if (op.type === 'save') {
        if (old)
          return refused('DUPLICATE_LEVEL', 'A drawing already has this ID');
        next = [...saved.levels, op.level];
      } else {
        if (!old) return refused('NOT_FOUND', 'The drawing no longer exists');
        next =
          op.type === 'delete'
            ? saved.levels.filter((level) => level.id !== id)
            : saved.levels.map((level) =>
                level.id === id
                  ? { ...level, price: op.price, note: op.note }
                  : level
              );
      }
      try {
        persist({ ...saved, levels: next });
        return ok();
      } catch (error) {
        return refused(error.code ?? 'WRITE_REFUSED', error.message);
      }
    },
  });

  function openReplay(item) {
    const key = JSON.stringify([
      namespace,
      'replay',
      1,
      item.symbol,
      item.sourceId,
    ]);
    const native = createStorageReplayPort(storage, key);
    let expected = storage.getItem(key);
    function read() {
      if (storage.getItem(key) !== expected)
        throw Error('Saved replay changed outside this instance');
      const record = native.read();
      if (
        record &&
        (record.symbol !== item.symbol ||
          record.instant < firstClose(item) ||
          record.instant > horizon(item) ||
          !record.levels.every(
            (level) =>
              level.symbol === item.symbol &&
              Number.isFinite(level.creationInstant) &&
              level.creationStep >= 0
          ))
      ) {
        throw Error('Saved replay does not match its market source');
      }
      return record;
    }
    const port = {
      read,
      async write(next) {
        const result = await native.write(next);
        if (result.ok) expected = JSON.stringify(next);
        return result;
      },
      remove() {
        native.remove();
        expected = null;
      },
    };
    const record = read();
    const clock = createReplayClock({
      start: firstClose(item) ?? 0,
      horizon: horizon(item) ?? 0,
    });
    const session = new ReplaySession(
      { clock, persistence: port },
      { symbol: item.symbol }
    );
    session.acknowledgeState(record);
    return { session, record, clock };
  }

  function updateFrame() {
    const item = instrument();
    if (!loaded) frame = blank();
    else {
      const asOf = mode === 'replay' ? replay.clock.now() : horizon(item);
      const contextId = JSON.stringify([item.sourceId, mode, asOf]);
      const key = JSON.stringify([item.symbol, saved.timeframe, contextId]);
      if (marketKey !== key) {
        marketResult = readMarketFrame({
          source: { bars: item.bars },
          rules: { symbol: item.symbol, baseTimeframe: baseTimeframe() },
          asOf: asOf ?? 0,
          granularity: saved.timeframe,
        });
        marketKey = key;
        completedOpens = new Set(marketResult.bars.map((bar) => bar.time));
      }
      const inReplay = mode === 'replay';
      replayDrawings = inReplay ? replay.session.drawingsAt() : null;
      const levels = inReplay ? replayDrawings.levels : drawings.levels();
      const id = inReplay ? replaySelection : drawings.selectedId;
      frame = {
        symbol: item.symbol,
        timeframe: saved.timeframe,
        contextId,
        bars: marketResult.bars,
        levels,
        selectedId: levels.some((level) => level.id === id) ? id : null,
        overlays: overlays.filter((overlay) =>
          sameChartContext(overlay.context, {
            symbol: item.symbol,
            timeframe: saved.timeframe,
            contextId,
          })
        ),
        presentation: {
          precision: item.precision ?? 2,
          minMove: item.minMove ?? 0.01,
        },
      };
    }
    view.setFrame(frame);
  }
  function publish(status, message = '', code = null, refresh = true) {
    if (disposed) return;
    if (refresh) updateFrame();
    const item = instrument();
    state = {
      symbol: saved.symbol,
      timeframe: saved.timeframe,
      mode,
      frame,
      levels: frame.levels,
      selectedId: frame.selectedId,
      selectedLevel:
        frame.levels.find((level) => level.id === frame.selectedId) ?? null,
      initialized: loaded,
      canUndo:
        loaded &&
        (mode === 'current' ? drawings.canUndo : replayDrawings.canUndo),
      canRedo:
        loaded &&
        (mode === 'current' ? drawings.canRedo : replayDrawings.canRedo),
      instant: loaded
        ? mode === 'replay'
          ? replay.clock.now()
          : horizon(item)
        : null,
      start: firstClose(item),
      horizon: horizon(item),
      stepIndex: mode === 'replay' ? replay.session.currentStep() : 0,
      playing: mode === 'replay' && transport,
      missing: loaded ? marketResult.missing : [],
      status,
      message,
      code,
    };
    for (const fn of listeners) fn(state);
  }
  function enqueue(operation, requiresLoaded = true) {
    const run = async () => {
      if (disposed) return refused('DISPOSED', 'Workspace was closed');
      if (requiresLoaded && !loaded)
        return refused(
          state.code ?? 'READ_FAILED',
          state.message || 'Workspace could not be read'
        );
      publish('saving', '', null, false);
      let result;
      try {
        if (requiresLoaded) verifyRecord();
        result = await operation();
      } catch (error) {
        result = refused(error.code ?? 'READ_FAILED', error.message);
      }
      publish(
        result.ok ? 'ready' : 'failed',
        result.message ?? '',
        result.code ?? null
      );
      return result;
    };
    const next = queue.then(run);
    queue = next.catch(() => {});
    return next;
  }
  function cancelTimer() {
    if (timer !== undefined) scheduler.clearTimeout(timer);
    timer = undefined;
  }
  function armTimer() {
    cancelTimer();
    if (
      disposed ||
      !transport ||
      mode !== 'replay' ||
      !replay.session.isPlaying
    )
      return;
    timer = scheduler.setTimeout(async () => {
      timer = undefined;
      const result = await enqueue(async () => {
        if (mode !== 'replay' || !transport || !replay.session.isPlaying)
          return ok();
        const moved = await replay.session.step(TF_SECONDS[saved.timeframe]);
        if (!moved.ok) return moved;
        if (replay.clock.now() === horizon(instrument())) {
          transport = false;
          return replay.session.pause();
        }
        return ok();
      });
      if (result.ok) armTimer();
      else if (!disposed) {
        transport = false;
        publish('failed', result.message, result.code, false);
      }
    }, playbackMs);
  }
  async function initialize() {
    const raw = recordPort.read();
    const data = parseRecord(raw);
    const candidate = openReplay(markets.get(data.symbol));
    let nextMode = 'current';
    if (candidate.record && !candidate.record.returnedToCurrent) {
      const restored = await candidate.session.restore();
      if (!restored.ok) return restored;
      nextMode = 'replay';
    }
    savedBytes = raw;
    saved = data;
    replay = candidate;
    mode = nextMode;
    loaded = true;
    drawings.acknowledgeRead(saved.levels, saved.symbol);
    return ok();
  }
  function replayOnly(operation) {
    return enqueue(() =>
      mode === 'replay'
        ? operation()
        : refused('NO_ACTIVE_REPLAY', 'Start historical replay first')
    );
  }
  async function replayDrawing(command) {
    switch (command.kind) {
      case 'create': {
        const result = await replay.session.createLevel(
          command.price,
          command.note
        );
        if (result.ok) replaySelection = result.id;
        return result;
      }
      case 'remove': {
        const result = await replay.session.removeLevel(command.id);
        if (result.ok && replaySelection === command.id) replaySelection = null;
        return result;
      }
    }
  }
  function applyIntent(encoded) {
    if (mode === 'current') return applyDrawingIntent(drawings, frame, encoded);
    // applyDrawingIntent performs the same context, payload type and visible-ID checks in both modes.
    const bridge = {
      create: (input) => replayDrawing({ kind: 'create', ...input }),
      select: (id) => {
        replaySelection = id;
      },
      remove: (id) => replayDrawing({ kind: 'remove', id }),
      move: (id, price) => replay.session.editLevel(id, price),
      edit: (id, { price, note }) => replay.session.editLevel(id, price, note),
    };
    return applyDrawingIntent(bridge, frame, encoded);
  }
  function intent(kind, fields) {
    return JSON.stringify({
      symbol: frame.symbol,
      timeframe: frame.timeframe,
      contextId: frame.contextId,
      kind,
      ...fields,
    });
  }
  async function startReplayAt(from) {
    if (mode === 'replay')
      return refused(
        'ACTIVE_REPLAY',
        'Return to current mode or reset the active replay first'
      );
    const item = instrument();
    if (
      !Number.isSafeInteger(from) ||
      !item.bars.length ||
      from < firstClose(item) ||
      from > horizon(item)
    )
      return refused(
        'OUT_OF_RANGE',
        'Choose a candle within the available history'
      );
    const result = await replay.session.start(from);
    if (result.ok) {
      mode = 'replay';
      replaySelection = null;
    }
    return result;
  }
  publish('loading');
  const ready = enqueue(initialize, false);
  return {
    view,
    ready,
    snapshot: () => state,
    subscribe(fn) {
      listeners.add(fn);
      fn(state);
      return () => listeners.delete(fn);
    },
    getScriptContext() {
      const item = instrument();
      return {
        symbol: saved.symbol,
        timeframe: saved.timeframe,
        contextId: frame.contextId,
        mode,
        asOf: state.instant,
        sourceBars: loaded ? item.bars : [],
        baseTimeframe: baseTimeframe(),
      };
    },
    setOverlays(next) {
      if (!disposed && overlays !== next) {
        overlays = next;
        publish(state.status, state.message, state.code);
      }
    },
    setSymbol(symbol) {
      return enqueue(async () => {
        if (!markets.has(symbol))
          return refused('UNKNOWN_SYMBOL', 'Instrument is unavailable');
        if (symbol === saved.symbol) return ok();
        if (mode === 'replay')
          return refused(
            'REPLAY_SYMBOL_BOUND',
            'Return to current mode to switch instruments'
          );
        const item = markets.get(symbol),
          next = openReplay(item);
        const timeframe = saved.timeframe;
        if (TF_SECONDS[timeframe] < TF_SECONDS[baseTimeframe(item)]) {
          return refused(
            'UNSUPPORTED_TIMEFRAME',
            'Select a timeframe supported by the requested instrument'
          );
        }
        if (next.record && !next.record.returnedToCurrent) {
          const restored = await next.session.restore();
          if (!restored.ok) return restored;
        }
        persist({ ...saved, symbol, timeframe });
        replay = next;
        mode =
          next.record && !next.record.returnedToCurrent ? 'replay' : 'current';
        drawings.select(null);
        replaySelection = null;
        return ok();
      });
    },
    setTimeframe(timeframe) {
      return enqueue(() => {
        if (
          !validTimeframe(timeframe) ||
          TF_SECONDS[timeframe] < TF_SECONDS[baseTimeframe()]
        )
          return refused(
            'UNSUPPORTED_TIMEFRAME',
            'Timeframe is unavailable for this source'
          );
        persist({ ...saved, timeframe });
        return ok();
      });
    },
    draw(encoded) {
      return enqueue(() => applyIntent(encoded));
    },
    addLevel(price) {
      return enqueue(() =>
        applyIntent(
          intent('create', {
            price: price === undefined ? frame.bars.at(-1)?.close : price,
          })
        )
      );
    },
    editLevel(price, note) {
      return enqueue(() =>
        applyIntent(intent('edit', { id: frame.selectedId, price, note }))
      );
    },
    removeLevel() {
      return enqueue(() =>
        applyIntent(intent('remove', { id: frame.selectedId }))
      );
    },
    undo() {
      return enqueue(() =>
        mode === 'current' ? drawings.undo() : replay.session.undoDrawing()
      );
    },
    redo() {
      return enqueue(() =>
        mode === 'current' ? drawings.redo() : replay.session.redoDrawing()
      );
    },
    startReplay(instant) {
      return enqueue(() =>
        startReplayAt(
          instant === undefined ? firstClose(instrument()) : instant
        )
      );
    },
    startReplayFromCandle(openTime) {
      const origin = frame;
      return enqueue(() => {
        if (
          !sameChartContext(origin, frame) ||
          !Number.isSafeInteger(openTime) ||
          !completedOpens.has(openTime)
        )
          return refused(
            'CANDLE_UNAVAILABLE',
            'Choose a completed candle on the current chart'
          );
        return startReplayAt(openTime + TF_SECONDS[frame.timeframe]);
      });
    },
    stepReplay() {
      return replayOnly(async () => {
        if (replay.clock.now() >= horizon(instrument()))
          return refused(
            'AT_HORIZON',
            'Replay reached the last available close'
          );
        return replay.session.step(TF_SECONDS[saved.timeframe]);
      });
    },
    playReplay() {
      return replayOnly(async () => {
        if (replay.clock.now() >= horizon(instrument()))
          return refused(
            'AT_HORIZON',
            'Replay reached the last available close'
          );
        const result = await replay.session.play();
        if (result.ok) {
          transport = true;
          armTimer();
        }
        return result;
      });
    },
    pauseReplay() {
      return replayOnly(async () => {
        const result = await replay.session.pause();
        if (result.ok) {
          transport = false;
          cancelTimer();
        }
        return result;
      });
    },
    resetReplay() {
      return enqueue(async () => {
        const result = await replay.session.reset();
        if (result.ok) {
          transport = false;
          cancelTimer();
          mode = 'current';
          replaySelection = null;
        }
        return result;
      });
    },
    restoreReplay() {
      return enqueue(async () => {
        if (!loaded) return initialize();
        verifyRecord();
        const result = await replay.session.restore();
        if (result.ok) {
          transport = false;
          cancelTimer();
          mode = 'replay';
          replaySelection = null;
        }
        return result;
      }, false);
    },
    returnToCurrent() {
      return replayOnly(async () => {
        const result = await replay.session.returnToCurrent();
        if (result.ok) {
          transport = false;
          cancelTimer();
          mode = 'current';
          replaySelection = null;
        }
        return result;
      });
    },
    dispose() {
      disposed = true;
      cancelTimer();
      listeners.clear();
    },
  };
}
