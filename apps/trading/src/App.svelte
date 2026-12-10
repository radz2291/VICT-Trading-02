<script>
  import { Button, ControlScope } from '@victframework/ui-svelte';
  import { TradingWorkspace } from '@vict-trading/workspace-svelte';
  import { instruments } from './fixtures.js';

  const workspaces = [
    { id: 'primary', label: 'Primary workspace', namespace: 'vict.trading.workspace.v1', symbol: 'XAUUSD' },
    { id: 'comparison', label: 'Comparison workspace', namespace: 'vict.trading.comparison.v1', symbol: 'EURUSD' },
  ];
  const storage = {
    getItem: (key) => localStorage.getItem(key),
    setItem: (key, value) => localStorage.setItem(key, value),
    removeItem: (key) => localStorage.removeItem(key),
  };
  const url = new URL(location.href);
  const chartParam = new URLSearchParams(url.hash.slice(1)).get('chart');
  const currentParam = url.searchParams.get('workspace');
  const initialWorkspace = currentParam === 'comparison' ? 'comparison' : 'primary';
  const initialChartLink = decodeChartLink(chartParam);
  if (chartParam !== null) {
    url.hash = '';
    history.replaceState(history.state, '', url);
  }
  let active = $state(initialWorkspace);
  let opened = $state([initialWorkspace]);

  function decodeChartLink(value) {
    if (!value || value.length > 1500) return;
    try {
      const link = JSON.parse(value);
      const instrument = instruments.find(item => item.symbol === link?.symbol);
      const frame = link?.range;
      if (!instrument || link.version !== 1 || !['15m','1h','4h'].includes(link.timeframe) ||
          !Number.isSafeInteger(frame?.from) || !Number.isSafeInteger(frame?.to) || frame.from >= frame.to)
        return;
      const cutoff = instrument.bars.at(-1).time + 900;
      if (link.contextId === JSON.stringify([instrument.sourceId, 'current', cutoff])) return link;
    } catch {
      return;
    }
  }

  function urlFor(id, link) {
    const target = new URL(location.href);
    if (id === 'comparison') target.searchParams.set('workspace', 'comparison');
    else target.searchParams.delete('workspace');
    target.hash = new URLSearchParams({ chart: JSON.stringify(link) });
    return target.href;
  }

  function switchWorkspace(id) {
    if (!opened.includes(id)) opened = [...opened, id];
    active = id;
    const target = new URL(location.href);
    if (id === 'comparison') target.searchParams.set('workspace', 'comparison');
    else target.searchParams.delete('workspace');
    history.replaceState(history.state, '', target);
  }
</script>

<ControlScope>
  <nav aria-label="Trading workspaces">
    {#each workspaces as item (item.id)}
      <Button label={item.label} variant={active===item.id?'primary':'secondary'}
        presentation={{'aria-current': active===item.id?'page':undefined}}
        onclick={()=>switchWorkspace(item.id)}/>
    {/each}
  </nav>
</ControlScope>
{#if chartParam !== null && !initialChartLink}
  <p class="link-message" role="status">This chart link could not be opened with the available data.</p>
{/if}
{#each workspaces as item (item.id)}
  {#if opened.includes(item.id)}
    <div hidden={active!==item.id} inert={active!==item.id}>
      <TradingWorkspace config={{
        title: item.id === 'primary' ? 'Trading workspace' : item.label,
        sourceLabel: 'Generated data',
        namespace: item.namespace,
        instruments,
        storage,
        initialSymbol: item.symbol,
        initialTimeframe: '15m',
        initialChartLink: item.id === initialWorkspace ? initialChartLink : undefined,
        chartLinkUrl: link => urlFor(item.id, link),
      }}/>
    </div>
  {/if}
{/each}

<style>
  nav {
    background: #f3f5f3;
    display: flex;
    gap: 6px;
    padding: 6px clamp(12px, 3vw, 44px);
  }
  nav :global(.vict-btn) {
    font-size: 12px;
    min-height: 28px;
    padding-block: 4px;
  }
  .link-message {
    margin: 8px clamp(12px, 3vw, 44px);
  }
</style>
