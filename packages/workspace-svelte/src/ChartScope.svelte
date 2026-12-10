<script>
  import { setContext } from 'svelte';
  import { chartScope } from './view.js';
  let { view, children } = $props();
  setContext(chartScope, () => view);
</script>

{@render children()}
