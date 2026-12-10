<script>
import {ControlScope,DocumentHost,catalogDescriptors,catalogImplementations} from '@victframework/ui-svelte';
import {plan,ui,stock} from './document.mjs';
import {createData} from './domain.mjs';
let response = $state('');
const data = createData();
// The fixture grants exactly one permission. Product authentication, durable storage and release selection are outside this probe.
async function dispatch(id,input){
  const command=plan.actions[id];
  if(!command || command.kind!=='mutation') throw Error('Action missing from compiled plan');
  const result=await data.mutate({resourceId:command.resourceId,op:command.op,input},
    {effect:'write',permissions:['workspace.save']});
  const records=await data.query({resourceId:command.resourceId,op:'list'},{effect:'read',permissions:[]});
  response=JSON.stringify({id,ok:result.ok,code:result.code,rows:records.rows,stock});
  return result;
}
</script>
<ControlScope><DocumentHost plan={ui} extensionDescriptors={catalogDescriptors} extensionImplementations={catalogImplementations} {dispatch} navigate={()=>{}} /></ControlScope>
<output>{response}</output>
<pre hidden id="installed-catalog">{JSON.stringify(catalogDescriptors)}</pre>
