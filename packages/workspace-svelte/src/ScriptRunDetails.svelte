<script>
  import {FormField} from '@victframework/ui-svelte';

  let {run} = $props();
  const uid = $props.id();
  let inspection = $state.raw(null);
  const format = new Intl.NumberFormat('en-US', {maximumFractionDigits: 8});
  const utc = time => {
    const date = new Date(time * 1000);
    return Number.isFinite(time) && Number.isFinite(date.valueOf())
      ? date.toISOString().replace('T', ' ').slice(0, 19) + ' UTC'
      : 'Time unavailable';
  };

  const trace = $derived.by(() => {
    const values = run?.equity;
    const times = run?.barTimes;
    if (run?.status !== 'succeeded' || !Array.isArray(values) || !Array.isArray(times)
      || !values.length || values.length !== times.length || !values.every(Number.isFinite)
      || !times.every(time => Number.isFinite(new Date(time * 1000).valueOf()))) return null;
    let low = values[0], high = values[0];
    for (const value of values) {
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
    const x = index => values.length === 1 ? 150 : 3 + 294 * index / (values.length - 1);
    const y = value => low === high ? 35 : 65 - 60 * (value - low) / (high - low);
    const path = values.map((value, index) =>
      (index === 0 ? 'M' : 'L') + x(index).toFixed(2) + ',' + y(value).toFixed(2)
    ).join(' ');
    return {values, times, low, high, path, x, y};
  });
  const bar = $derived(trace ? Math.max(0, Math.min(trace.values.length - 1,
    inspection?.id === run.id ? inspection.index : trace.values.length - 1)) : 0);
  function inspect(_name, text) {
    const index = Number(text) - 1;
    if (trace && Number.isInteger(index) && index >= 0 && index < trace.values.length)
      inspection = {id: run.id, index};
  }
</script>

{#if run?.status === 'succeeded'}
  <section class="script-run-details" aria-label="Script run details">
    <h3>Simulated equity</h3>
    {#if trace}
      <figure>
        <svg viewBox="0 0 300 70" preserveAspectRatio="none" role="img" aria-label={'Simulated equity over ' + trace.values.length + ' bars'}>
          <path d={trace.path} fill="none" stroke="currentColor" stroke-width="1.7" vector-effect="non-scaling-stroke"/>
          <circle cx={trace.x(bar)} cy={trace.y(trace.values[bar])} r="2.8" fill="currentColor"/>
        </svg>
        <figcaption><span>Low {format.format(trace.low)}</span><span>High {format.format(trace.high)}</span></figcaption>
      </figure>
      <details>
        <summary>Inspect equity by bar ({trace.values.length})</summary>
        <FormField formId={uid} field={{name:'equity-bar',label:'Bar (1–' + trace.values.length + ')',widget:'number'}}
          text={String(bar + 1)} checked={false} disabled={false} onText={inspect} onChecked={()=>{}}/>
        <p aria-live="polite">{utc(trace.times[bar])} · Equity {format.format(trace.values[bar])}</p>
      </details>
    {:else}
      <p>Per-bar equity unavailable for this run.</p>
    {/if}
    <h3>Unfilled orders</h3>
    {#if Array.isArray(run.unfilledOrders)}
      {#each run.unfilledOrders as order}
        <p>{utc(order.signalBarTime)} · {order.side} {order.size} · {order.reason === 'range-ended' ? 'Range ended before the next fill' : order.reason}</p>
      {:else}
        <p>No unfilled orders.</p>
      {/each}
    {:else}
      <p>Unfilled order history unavailable for this run.</p>
    {/if}
  </section>
{/if}

<style>
  figure { margin: .5rem 0; }
  svg { display: block; width: 100%; height: 5rem; color: var(--desk-green, currentColor); }
  figcaption { display: flex; justify-content: space-between; gap: 1rem; font-size: .8em; }
  p, figcaption { font-variant-numeric: tabular-nums; }
</style>
