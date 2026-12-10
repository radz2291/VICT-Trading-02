<script>
  import { TradingWorkspace } from '@vict-trading/workspace-svelte';
  import { instruments } from './instruments.js';

  let firstMounted = $state(true);
  let denyFirst = $state(false);
  let refuseWrites = false;
  const storage = {
    getItem(key) { return localStorage.getItem(key); },
    setItem(key, value) {
      if (refuseWrites) throw new Error('Synthetic storage refusal');
      localStorage.setItem(key, value);
    },
    removeItem(key) {
      if (refuseWrites) throw new Error('Synthetic storage refusal');
      localStorage.removeItem(key);
    },
  };
  const copper = {
    instruments, initialSymbol: 'COPPER', initialTimeframe: '15m',
    storage, namespace: 'external-copper', title: 'Copper study',
    sourceLabel: 'Generated metals', layout: 'side', theme: 'dark',
  };
  const silver = {
    instruments, initialSymbol: 'SILVER', initialTimeframe: '1h',
    storage: localStorage, namespace: 'external-silver', title: 'Silver study',
    sourceLabel: 'Generated metals', layout: 'below', theme: 'light',
    configureDocuments(documents) {
      const drawing = documents.find(document => document.id === 'drawing');
      if (!drawing?.nodes.addLevel) throw new Error('Drawing action missing from public composition');
      drawing.nodes.addLevel.props.label = { type: 'literal', value: 'Mark silver level' };
      return documents;
    },
  };
</script>

<nav aria-label="Fixture controls">
  <button onclick={() => (firstMounted = !firstMounted)}>
    {firstMounted ? 'Unmount first workspace' : 'Remount first workspace'}
  </button>
  {#if !firstMounted}
    <label><input type="checkbox" bind:checked={denyFirst} /> Deny first workspace actions</label>
  {/if}
  <label>
    <input type="checkbox" onchange={(event) => { refuseWrites = event.currentTarget.checked; }} />
    Refuse first workspace writes
  </label>
</nav>
{#if firstMounted}
  <section aria-label="First fixture" id="first">
    <TradingWorkspace config={denyFirst ? { ...copper, permissions: [] } : copper} />
  </section>
{/if}
<section aria-label="Second fixture" id="second"><TradingWorkspace config={silver} /></section>

<style>
  :global(body) { margin: 0; }
  nav { display: flex; flex-wrap: wrap; gap: 1rem; padding: .75rem; align-items: center; }
</style>
