<script>
  import '@victframework/ui-svelte/styles.css';
  import '@victframework/ui-svelte/catalog.css';
  import {
    ControlScope,
    DocumentHost,
    catalogImplementations,
  } from '@victframework/ui-svelte';
  import {
    ChartScope,
    chartImplementation,
  } from '@vict-trading/workspace-svelte';
  import { plan, descriptors } from './document.mjs';
  import { makeModel } from './simulation.js';
  const implementations = [...catalogImplementations, chartImplementation];
  const models = [makeModel('XAUUSD', 2000, 2), makeModel('EURUSD', 1.05, 5)];
  let first = $state(true);
  window.probe = {
    models,
    mountFirst(value) {
      first = value;
    },
  };
</script>

{#each models as model, i}
  {#if i || first}
    <div
      id={'view' + i}
      class="market"
      class:dark={i === 1}
      style={'--vict-color-surface:' +
        (i ? '#172332' : '#ffffff') +
        ';--trading-chart-height:210px'}
    >
      <ChartScope view={model.view}>
        <ControlScope
          ><DocumentHost
            {plan}
            extensionDescriptors={descriptors}
            extensionImplementations={implementations}
            dispatch={model.dispatch}
            navigate={() => {}}
          /></ControlScope
        >
      </ChartScope>
    </div>
  {/if}
{/each}

<style>
  .market {
    font-family: var(--vict-font-family);
    font-size: var(--vict-font-sizeBase);
    color: var(--vict-color-text);
    background: var(--vict-color-surface);
    padding: var(--vict-space-2);
  }
  .dark {
    --vict-color-text: #eff3f7;
    --vict-color-border: #425566;
    --vict-color-accent: #75cfb6;
    --vict-color-accentContrast: #12221b;
  }
</style>
