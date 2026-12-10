<script>
  import { setContext } from 'svelte';
  import { chartScope, chartPreferencesScope } from './view.js';
  let { view, preferences, children } = $props();
  setContext(chartScope, () => view);
  setContext(chartPreferencesScope, () => preferences);
</script>

{@render children()}
