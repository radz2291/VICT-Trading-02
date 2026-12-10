<script>
  import {onMount,untrack} from 'svelte';
  import {ControlScope,FormField} from '@victframework/ui-svelte';
  import '@victframework/ui-svelte/styles.css';
  import '@victframework/ui-svelte/catalog.css';
  import ChartScope from './ChartScope.svelte';
  import Fragment from './Fragment.svelte';
  import {compileWorkspace,workspaceDocuments} from './fragments.js';
  import {createWorkspaceDispatch} from './commands.js';
  import {createWorkspaceController} from './workspace-controller.js';
  import {createScriptController} from './script-controller.js';
  import './workspace.css';

  let {config}=$props();
  const uid=$props.id();
  const settings=untrack(()=>config);
  const documents=workspaceDocuments();
  const plan=compileWorkspace(settings.configureDocuments?.(documents) ?? documents);
  let workspace=$state.raw(), scripts=$state.raw(), market=$state.raw(), library=$state.raw(), dispatcher;
  let panel=$state(''), note=$state(''), price=$state(''), replayTime=$state(''), inputs=$state('{}'), range=$state('200');
  let warning=$state(''), problem=$state(''), comparisonId=$state('');
  const number=(value,digits=2)=>Number.isFinite(value)?value.toLocaleString('en-US',{minimumFractionDigits:digits,maximumFractionDigits:digits}):'—';
  const utc=value=>Number.isFinite(value)?new Date(value*1000).toISOString().slice(0,16).replace('T',' ')+' UTC':'—';
  const accepted=()=>({ok:true});
  const refused=(message)=>({ok:false,code:'INVALID_INPUT',message});
  const openPanel=name=>{panel=panel===name?'':name;return accepted()};
  const option=(value,label)=>({value:String(value),label});
  const instrument=$derived(settings.instruments.find(item=>item.symbol===market?.symbol));
  const bars=$derived(market?.frame?.bars ?? []);
  const candle=$derived(bars.at(-1));
  const run=$derived(library?.selectedRun);
  const view=$derived({
    symbol:market?.symbol??'',instruments:settings.instruments.map(item=>option(item.symbol,item.symbol)),
    levels:(market?.levels??[]).map((v,i)=>option(v.id,(v.note || 'Level '+(i+1))+' · '+number(v.price,instrument?.precision))),
    levelId:market?.selectedId??'',noUndo:!market?.canUndo,noRedo:!market?.canRedo,
    templates:(library?.templates??[]).map(v=>option(v,v)),templateHint:'Add indicator',
    draftId:library?.selectedDraftId??'',drafts:(library?.drafts??[]).map(v=>option(v.id,v.name)),
    runId:run?.id??'',runs:(library?.runs??[]).map(v=>option(v.id,v.draftName+' · '+v.shortId)),
    plot:library?.activePlot??'',plots:(library?.plotNames??[]).map(v=>option(v,v)),
    comparisons:(library?.runs??[]).filter(v=>v.id!==run?.id).map(v=>option(v.id,v.draftName+' · '+v.shortId)),compareId:comparisonId||'Compare with…',
    running:!!library?.running
  });
  $effect(()=>{
    const level=market?.selectedLevel;
    price=level ? String(level.price) : '';
    note=level?.note??'';
  });
  function selectLevel(id){
    const {symbol,timeframe,contextId}=workspace.view.captureLink() ?? {};
    return workspace.draw(JSON.stringify({kind:'select',id,symbol,timeframe,contextId}));
  }
  function saveLevel(){
    if(!price.trim() || !Number.isFinite(Number(price))) return refused('Enter a valid price.');
    return workspace.editLevel(Number(price),note);
  }
  function startReplay(){
    if(!replayTime.trim()) return workspace.startReplay();
    const seconds=Date.parse(replayTime.trim().replace(' ','T').replace(/Z$/,'')+'Z')/1000;
    if(!Number.isFinite(seconds)) return refused('Enter a UTC date and time, such as 2026-01-07 12:00.');
    return workspace.startReplay(seconds);
  }
  function handlers(){
    const methods={
      instrument:v=>workspace.setSymbol(v),timeframe:v=>workspace.setTimeframe(v),
      drawings:()=>openPanel('Drawings'),replay:()=>openPanel('Replay'),scripts:()=>openPanel('Scripts'),close:()=>{panel='';return accepted()},
      draw:v=>workspace.draw(v),addLevel:()=>workspace.addLevel(),selectLevel,saveLevel,removeLevel:()=>workspace.removeLevel(),
      undo:()=>workspace.undo(),redo:()=>workspace.redo(),
      startReplay,step:()=>workspace.stepReplay(),play:()=>workspace.playReplay(),pause:()=>workspace.pauseReplay(),
      reset:()=>workspace.resetReplay(),restore:()=>workspace.restoreReplay(),current:()=>workspace.returnToCurrent(),
      template:v=>scripts.add(v),selectDraft:v=>scripts.selectDraft(v),saveScript:()=>scripts.save(),removeScript:()=>scripts.remove(),
      run:()=>scripts.run({inputs,rangeBars:Number(range)}),selectRun:v=>scripts.selectRun(v),selectPlot:v=>scripts.selectPlot(v),
      compare:async v=>{const r=await scripts.compare(run?.id,v);if(r?.ok)comparisonId=v;return r}
    };
    return Object.fromEntries(Object.entries(methods).map(([name,fn])=>['trading.'+name.toLowerCase(),fn]));
  }
  onMount(()=>{
    let alive=true;
    let unsubMarket,unsubScripts;
    try{
      workspace=createWorkspaceController(settings);
      scripts=createScriptController({workspace,storage:settings.storage,namespace:settings.namespace,fill:settings.fill});
      dispatcher=createWorkspaceDispatch({plan,handlers:handlers(),permissions:settings.permissions,onResult:(id,result)=>{
        warning=result.ok?'':result.message || result.code;
        settings.onActionResult?.(id,result);
      }});
      unsubMarket=workspace.subscribe(value=>{market=value});
      unsubScripts=scripts.subscribe(value=>{library=value});
      Promise.all([workspace.ready,scripts.ready]).then(results=>{
        if(alive) for(const result of results) if(result?.ok===false)warning=result.message||result.code;
      }).catch(error=>{if(alive)warning=error.message});
    }catch(error){problem=error.message;}
    return ()=>{alive=false;dispatcher?.dispose();unsubMarket?.();unsubScripts?.();scripts?.dispose();workspace?.dispose()};
  });
  const dispatch=(id,input)=>dispatcher.execute(id,input);
  function changeText(field,value){
    if(field==='Price')price=value;
    if(field==='Note')note=value;
    if(field==='Start time (UTC)')replayTime=value;
    if(field==='Name')scripts.edit({name:value});
    if(field==='Source')scripts.edit({source:value});
    if(field==='Inputs')inputs=value;
    if(field==='Bars')range=value;
  }
  function handleKey(event){
    if(event.key==='Escape' && panel && !document.querySelector('[data-select-content][data-state="open"]')){
      panel='';
    }
  }
</script>

{#snippet controls(name)}
  <Fragment {plan} {name} {view} {dispatch}/>
{/snippet}
{#snippet field(label,text,widget='text')}
  <FormField formId={uid} field={{name:label,label,widget}} text={text??''} checked={false} onText={changeText} onChecked={()=>{}}/>
{/snippet}

<section class="trading-workspace" class:theme-dark={settings.theme==='dark'} class:below={settings.layout==='below'} data-timeframe={market?.timeframe} aria-label={settings.title??'Trading workspace'} onkeydown={handleKey}>
  <ControlScope>
    <header class="workspace-mast">
      <div class="workspace-title"><span class="vict-wordmark">VICT</span><h1>{settings.title??'Trading workspace'}</h1></div>
      <span class="data-source"><i></i>{settings.sourceLabel??'Fixture data'}</span>
    </header>
    {#if problem}
      <p class="workspace-warning" role="alert">{problem}</p>
    {:else if !workspace || !market}
      <p role="status">Loading workspace…</p>
    {:else}
      <ChartScope view={workspace.view}>
        <div class="workspace-content">
          <section class="market-strip" aria-label="Market and tools">
            <div class="market-picker"><div class="instrument-picker">{@render controls('instrument')}</div><div class="timeframe-picker">{@render controls('timeframes')}</div></div>
            <div class="panel-toggles">{@render controls('panels')}</div>
          </section>
          <div class="work-area" class:panel-visible={!!panel}>
            <article class="chart-card">
              <header class="quote-header">
                <div><p class="market-name">{instrument?.name??market.symbol} <span> / {market.timeframe}</span></p>
                  <div class="market-price">{number(candle?.close,instrument?.precision)}</div></div>
                <div class="ohlc"><div><span>Open</span><b>{number(candle?.open,instrument?.precision)}</b></div><div><span>High</span><b>{number(candle?.high,instrument?.precision)}</b></div><div><span>Low</span><b>{number(candle?.low,instrument?.precision)}</b></div></div>
              </header>
              <div class="drawing-bar">{@render controls('drawing')}</div>
              <div class="chart-region">{@render controls('pricechart')}</div>
              <footer class="chart-footer"><span><i class:replaying={market.mode==='replay'}></i>{market.mode==='replay'?'Blind replay':'Current fixture'}</span><time>{utc(market.instant??market.horizon)}</time></footer>
              {#if !bars.length}<p class="workspace-warning">No complete candles are available at this time.</p>{/if}
              {#if market.missing?.length}<details class="gap-details"><summary>Missing intervals ({market.missing.length})</summary>{#each market.missing as gap}<div>{utc(gap.from)} – {gap.to==null?'Resumption unavailable':utc(gap.to)}</div>{/each}</details>{/if}
            </article>
            {#if panel}
              <aside class="workspace-panel" aria-label={panel+' tools'}>
                <header class="panel-heading"><h2>{panel}</h2>{@render controls('closepanel')}</header>
                {#if panel==='Drawings'}
                  {#if market.levels?.length}
                    <label class="section-label">Price levels</label>{@render controls('levels')}
                    {#if market.selectedLevel}
                      {@render field('Price',price)}{@render field('Note',note)}{@render controls('editlevel')}
                    {:else}<p>Select a level to edit its price or note.</p>{/if}
                  {:else}<p>Add a price level to the chart to edit it here.</p>{/if}
                {:else if panel==='Replay'}
                  {#if market.mode==='replay'}
                    <div class="session-time"><span class="section-label">Replay clock</span><strong>{utc(market.instant)}</strong></div>
                    {@render controls('replaytools')}
                  {:else}
                    <p>Step through complete candles from a historical starting point.</p>
                    {@render field('Start time (UTC)',replayTime)}
                    <small>Available {utc(market.start)} – {utc(market.horizon)}</small>
                    {@render controls('start')}
                    {@render controls('restore')}
                  {/if}
                {:else if panel==='Scripts' && library}
                  {@render controls('templates')}
                  {#if library.drafts?.length}{@render controls('drafts')}{/if}
                  {#if library.buffer}
                    {@render field('Name',library.buffer.name)}
                    {@render field('Source',library.buffer.source,'json')}
                    <div class="script-inputs">{@render field('Inputs',inputs,'json')}{@render field('Bars',range)}</div>
                    {@render controls('scripttools')}
                    {#if library.dirty}<small>Unsaved changes</small>{/if}
                  {:else}<p>Choose an indicator or a script template to start.</p>{/if}
                  {#if library.runs?.length}
                    <h3>Runs</h3>{@render controls('runs')}
                  {/if}
                  {#if run}
                    <div class="result-summary"><strong>{run.draftName}</strong><span>{run.status}</span></div>
                    <small>{run.timeframe} · {run.rangeBars} bars · {utc(run.toTime)}</small>
                    {#if run.errorMessage}<p class="workspace-warning">{run.errorMessage}</p>{/if}
                    {#if run.stats}<dl class="run-stats">{#each Object.entries(run.stats) as [key,value]}
                      {#if typeof value==='number'}<div><dt>{key.replace(/([A-Z])/g,' $1')}</dt><dd>{number(value,Number.isInteger(value)?0:2)}</dd></div>{/if}
                    {/each}</dl>{/if}
                    {#if library.plotNames?.length}{@render controls('plots')}{/if}
                    {#if view.comparisons.length}{@render controls('comparisons')}{/if}
                    {#if library.comparison}<details open><summary>Run comparison</summary><pre>{JSON.stringify(library.comparison,null,2)}</pre></details>{/if}
                  {/if}
                {/if}
              </aside>
            {/if}
          </div>
          {#if warning || market.status==='failed' || library?.status==='failed'}
            <p class="workspace-warning" role="alert">{warning||market.message||library.message}</p>
          {/if}
        </div>
      </ChartScope>
    {/if}
  </ControlScope>
</section>
