<script>
  import { getContext, untrack } from 'svelte';
  import {
    createChart,
    defaultChartPresentation,
  } from '@vict-trading/chart-workspace';
  import { chartScope, chartPreferencesScope, sameChartContext } from './view.js';

  let { props, presentation, io } = $props();
  const getView = getContext(chartScope);
  const getPreferences = getContext(chartPreferencesScope);
  let plot = $state();
  let readout = $state('');
  let market = $state('');
  let levelCount = $state(0),
    markerCount = $state(0);
  let lastBarTime = $state();
  let visibleRange = $state.raw();

  $effect(() => {
    if (!plot) return;
    const view = getView?.();
    if (!view) throw Error('Mount ChartScope around the trading document');
    const container = plot;
    return untrack(() => mountChart(container, view));
  });

  function mountChart(container, view) {
    let current,
      layers = [],
      pendingRange;
    const emit = (fields) => {
      if (!current) return;
      const { symbol, timeframe, contextId } = current;
      io?.emit(
        'drawingIntent',
        JSON.stringify({ symbol, timeframe, contextId, ...fields }),
      );
    };
    const preferences = getPreferences?.();
    const controller = createChart({ container }, [], {
      isPickingCandle: () => !!props.pickCandle,
      onPickCandle(openTime) {
        if (!current) return;
        const { symbol, timeframe, contextId } = current;
        io?.emit('candlePicked', JSON.stringify({ symbol, timeframe, contextId, openTime }));
      },
      onVisibleRangeChange() {
        if (pendingRange !== undefined) cancelAnimationFrame(pendingRange);
        pendingRange = requestAnimationFrame(() => {
          pendingRange = undefined;
          const link = view.captureLink();
          visibleRange = link?.range;
          if (link && preferences) preferences.saveViewport(link);
        });
      },
      onCrosshairMove(read) {
        const bar = read?.bar;
        if (!bar || !current) {
          readout = '';
          return;
        }
        const n =
          current.presentation?.precision ?? defaultChartPresentation.precision;
        const utc =
          new Date(bar.time * 1000).toISOString().slice(0, 16).replace('T', ' ') +
          ' UTC';
        readout =
          utc +
          ' · O ' +
          bar.open.toFixed(n) +
          ' H ' +
          bar.high.toFixed(n) +
          ' L ' +
          bar.low.toFixed(n) +
          ' C ' +
          bar.close.toFixed(n);
      },
      onCreateAtPrice: (price) => emit({ kind: 'create', price }),
      onSelectLevel: (id) => emit({ kind: 'select', id }),
      onLevelMoved: (id, price) => emit({ kind: 'move', id, price }),
    });

    function applyTheme() {
      const style = getComputedStyle(container);
      const token = (name, fallback) =>
        style.getPropertyValue(name).trim() || fallback;
      const defaults = defaultChartPresentation;
      controller.applyPresentation({
        ...defaults,
        background: token('--vict-color-surface', defaults.background),
        text: token('--vict-color-text', defaults.text),
        grid: token('--vict-color-border', defaults.grid),
        border: token('--vict-color-border', defaults.border),
        selected: token('--vict-color-focusRing', defaults.selected),
        overlay: token('--vict-color-accent', defaults.overlay),
        level: token('--trading-level', defaults.level),
        rise: token('--trading-rise', defaults.rise),
        fall: token('--trading-fall', defaults.fall),
        fontFamily: style.fontFamily || defaults.fontFamily,
        fontSize: parseFloat(style.fontSize) || defaults.fontSize,
        ...current?.presentation,
      });
    }

    const observer = new MutationObserver(applyTheme);
    for (let ancestor = container; ancestor; ancestor = ancestor.parentElement) {
      observer.observe(ancestor, {
        attributes: true,
        attributeFilter: ['class', 'style', 'data-theme', 'data-density'],
      });
    }
    const scheme = window.matchMedia('(prefers-color-scheme: dark)');
    scheme.addEventListener('change', applyTheme);
    const detach = view.attach(controller, () => current);
    const unsubscribe = view.subscribe((frame) => {
      const previous = current;
      current = frame;
      market =
        frame.symbol +
        ' · ' +
        frame.timeframe +
        (frame.bars.length ? '' : ' · No bars available');
      const changed = !sameChartContext(previous, frame);
      const range =
        previous?.symbol === frame.symbol && previous.timeframe === frame.timeframe
          ? controller.visibleRange() : null;
      const replaceLayers =
        changed ||
        previous?.bars !== frame.bars ||
        previous?.overlays !== frame.overlays;
      if (replaceLayers) {
        for (const layer of layers) layer.remove();
        layers = [];
      }
      if (previous?.bars !== frame.bars || changed) {
        readout = '';
        controller.setData(frame.bars, 'fit');
        // A removed marker series can briefly leave the LWC time index empty.
        // Restore the overlap only after the candle series has a usable time index.
        if (range && frame.bars.length > 1 && controller.visibleRange()) {
          let from = frame.bars.find((bar) => bar.time >= range.from)?.time;
          let to = frame.bars.findLast((bar) => bar.time <= range.to)?.time;
          if (
            previous.bars.at(-1)?.time === range.to &&
            frame.bars.at(-1).time > range.to
          ) {
            const desiredPixels =
              parseFloat(
                getComputedStyle(container).getPropertyValue(
                  '--trading-candle-width',
                ),
              ) || 8;
            const visibleCount = previous.bars.filter(
              (bar) => bar.time >= range.from,
            ).length;
            const windowSize =
              range.from <= previous.bars[0]?.time
                ? Math.max(
                    visibleCount,
                    Math.floor(container.clientWidth / desiredPixels),
                  )
                : visibleCount;
            from = frame.bars[Math.max(0, frame.bars.length - windowSize)].time;
            to = frame.bars.at(-1).time;
          }
          if (from < to) controller.setVisibleRange({ from, to });
        }
        lastBarTime = frame.bars.at(-1)?.time;
        if (
          frame.bars.length > 1 &&
          (!previous?.bars.length || previous.symbol !== frame.symbol || previous.timeframe !== frame.timeframe)
        ) {
          const desiredPixels =
            parseFloat(
              getComputedStyle(container).getPropertyValue(
                '--trading-candle-width',
              ),
            ) || 8;
          const count = Math.max(
            2,
            Math.floor(container.clientWidth / Math.max(1, desiredPixels)),
          );
          if (frame.bars.length > count)
            controller.setVisibleRange({
              from: frame.bars.at(-count).time,
              to: frame.bars.at(-1).time,
            });
        }
      }
      if (!previous || previous.presentation !== frame.presentation) applyTheme();
      const levels = (frame.levels ?? []).filter(
        (level) => !level.symbol || level.symbol === frame.symbol,
      );
      controller.setLevels(levels);
      levelCount = levels.length;
      controller.setSelected(
        levels.some((level) => level.id === frame.selectedId)
          ? frame.selectedId
          : null,
      );
      if (replaceLayers) {
        const times = new Set(frame.bars.map((bar) => bar.time));
        let displayedMarkers = 0;
        for (const overlay of frame.overlays ?? []) {
          if (!sameChartContext(frame, overlay.context)) continue;
          const layer = controller.addOverlay(overlay.spec);
          layer.setData(overlay.points.filter((point) => times.has(point.time)));
          const visibleMarkers = (overlay.markers ?? []).filter((marker) =>
            times.has(marker.time),
          );
          layer.setMarkers(visibleMarkers);
          displayedMarkers += visibleMarkers.length;
          layers.push(layer);
        }
        markerCount = displayedMarkers;
      }
      if (changed) {
        const savedLink = preferences?.viewport(frame);
        if (savedLink) view.restoreLink(savedLink);
      }
      visibleRange = controller.visibleRange();
    });
    return () => {
      unsubscribe();
      detach();
      observer.disconnect();
      scheme.removeEventListener('change', applyTheme);
      if (pendingRange !== undefined) cancelAnimationFrame(pendingRange);
      controller.destroy();
    };
  }
</script>

<section
  {...presentation?.target('root')}
  aria-label={props.label ?? 'Price chart'}
  data-chart-levels={levelCount} data-chart-markers={markerCount}
  data-chart-last-bar={lastBarTime}
  data-chart-view-start={visibleRange?.from}
  data-chart-view-end={visibleRange?.to}
>
  <div
    {...presentation?.target('plot')}
    class:plot-height={true}
    class:picking={props.pickCandle}
    bind:this={plot}
  ></div>
  <output aria-label="Chart readout">{readout || market}</output>
</section>

<style>
  .plot-height {
    min-width: 0;
    height: var(--trading-chart-height, 20rem);
  }
  .picking { cursor: crosshair; }
  output {
    display: block;
    min-height: 1.5em;
    font-variant-numeric: tabular-nums;
  }
</style>
