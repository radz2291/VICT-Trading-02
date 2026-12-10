<script>
  import {DocumentHost,catalogImplementations} from '@victframework/ui-svelte';
  import {descriptors} from './fragments.js';
  import {chartImplementation} from './index.js';
  let {plan,name,view,dispatch}=$props();
  const implementations=[...catalogImplementations,chartImplementation];
</script>
<DocumentHost plan={plan.documentPlans[name+'@1']} extensionDescriptors={descriptors} extensionImplementations={implementations}
  {view} {dispatch} navigate={()=>{}} />
