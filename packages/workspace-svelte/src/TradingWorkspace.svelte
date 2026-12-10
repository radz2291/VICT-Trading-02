<script>
  import {onMount,untrack} from 'svelte';
  import {ControlScope,FormField} from '@victframework/ui-svelte';
  import '@victframework/ui-svelte/styles.css';
  import '@victframework/ui-svelte/catalog.css';
  import ChartScope from './ChartScope.svelte';
  import Fragment from './Fragment.svelte';
  import SimulationDesk from './SimulationDesk.svelte';
  import ScriptRunDetails from './ScriptRunDetails.svelte';
  import {compileWorkspace,workspaceDocuments,workspacePermissions} from './fragments.js';
  import {createWorkspaceDispatch} from './commands.js';
  import {createWorkspaceController} from './workspace-controller.js';
  import {createScriptController} from './script-controller.js';
  import {createWorkspacePreferences} from './preferences.js';
  import {sameChartContext} from './view.js';
  import './workspace.css';

  let {config}=$props();
  const uid=$props.id();
  const settings=untrack(()=>config);
  const documents=workspaceDocuments();
  const plan=compileWorkspace(settings.configureDocuments?.(documents) ?? documents);
  const canEditScripts=(settings.permissions??workspacePermissions).includes('scripts.write');
  const preferences=createWorkspacePreferences(settings);
  const appearance=preferences.appearance();
  let workspace=$state.raw(), scripts=$state.raw(), market=$state.raw(), library=$state.raw(), dispatcher;
  let panel=$state(''), note=$state(''), price=$state(''), replayTime=$state(''), inputs=$state('{}'), range=$state('200');
  let warning=$state(appearance.message??''), problem=$state(''), comparisonId=$state('');
  let pickingCandle=$state(false), pickedCandle=$state(null), replayDay=$state('');
  let theme=$state(appearance.theme), layout=$state(appearance.layout), chartUrl=$state(''), linkCopied=$state(false);
  const number=(value,digits=2)=>Number.isFinite(value)?value.toLocaleString('en-US',{minimumFractionDigits:digits,maximumFractionDigits:digits}):'—';
  const utc=value=>Number.isFinite(value)?new Date(value*1000).toISOString().slice(0,16).replace('T',' ')+' UTC':'—';
  const dayId=value=>new Date(value*1000).toISOString().slice(0,10);
  const dateLabel=new Intl.DateTimeFormat('en-GB',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
  const timeLabel=new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'UTC'});
  const accepted=()=>({ok:true});
  const refused=(message)=>({ok:false,code:'INVALID_INPUT',message});
  const openPanel=async name=>{
    if(panel==='Scripts' && library?.dirty){
      const saved=await dispatcher.execute('trading.savescript',{value:''});
      if(!saved.ok)return saved;
    }
    panel=panel===name?'':name;
    if(panel!=='Replay')pickingCandle=false;
    return accepted();
  };
  const option=(value,label)=>({value:String(value),label});
  const formatValue=value=>value==null?'—':typeof value==='object'?JSON.stringify(value):String(value);
  const instrument=$derived(settings.instruments.find(item=>item.symbol===market?.symbol));
  const bars=$derived(market?.frame?.bars ?? []);
  const candle=$derived(bars.at(-1));
  const run=$derived(library?.selectedRun);
  const availableDays=$derived.by(()=>{
    if(panel!=='Replay'||market?.mode!=='current')return [];
    return [...new Set(bars.map(bar=>dayId(bar.time)))].reverse().map(day=>option(day,dateLabel.format(new Date(day))));
  });
  const dayCandles=$derived(
    replayDay ? bars.filter(bar=>dayId(bar.time)===replayDay).map(bar=>option(bar.time,timeLabel.format(bar.time*1000)+' UTC')) : []
  );
  const view=$derived({
    symbol:market?.symbol??'',instruments:settings.instruments.map(item=>option(item.symbol,item.symbol)),
    tf0:market?.timeframe==='15m',tf1:market?.timeframe==='1h',tf2:market?.timeframe==='4h',
    levels:(market?.levels??[]).map((v,i)=>option(v.id,(v.note || 'Level '+(i+1))+' · '+number(v.price,instrument?.precision))),
    levelId:market?.selectedId??'',noUndo:!market?.canUndo,noRedo:!market?.canRedo,
    templates:(library?.templates??[]).map(v=>option(v,v)),templateHint:'Add indicator',
    draftId:library?.selectedDraftId??'',drafts:(library?.drafts??[]).map(v=>option(v.id,v.name)),
    runId:run?.id??'',runs:(library?.runs??[]).map(v=>option(v.id,v.draftName+' · '+v.shortId)),
    plot:library?.activePlot??'',plots:(library?.plotNames??[]).map(v=>option(v,v)),
    comparisons:(library?.runs??[]).filter(v=>v.id!==run?.id).map(v=>option(v.id,v.draftName+' · '+v.shortId)),compareId:comparisonId||'Compare with…',
    running:!!library?.running,
    pickingCandle,day:replayDay||'Choose a date',days:availableDays,replayCandle:pickedCandle===null?'Choose a time':String(pickedCandle),replayCandles:dayCandles,
    theme,layout,themes:[option('light','Light'),option('dark','Dark')],
    layouts:[option('side','Beside the chart'),option('below','Below the chart')],
  });
  $effect(()=>{
    const level=market?.selectedLevel;
    price=level ? String(level.price) : '';
    note=level?.note??'';
  });
  function selectLevel(id){
    const {symbol,timeframe,contextId}=workspace.snapshot().frame;
    return workspace.draw(JSON.stringify({kind:'select',id,symbol,timeframe,contextId}));
  }
  function saveLevel(){
    if(!price.trim() || !Number.isFinite(Number(price))) return refused('Enter a valid price.');
    return workspace.editLevel(Number(price),note);
  }
  function startReplay(){
    if(pickedCandle!==null) return workspace.startReplayFromCandle(pickedCandle);
    if(!replayTime.trim()) return bars.length
      ? workspace.startReplayFromCandle(bars[0].time)
      : refused('No complete candles are available for this market and timeframe.');
    const seconds=Date.parse(replayTime.trim().replace(' ','T').replace(/Z$/,'')+'Z')/1000;
    if(!Number.isFinite(seconds)) return refused('Enter a UTC date and time, such as 2026-01-07 12:00.');
    return workspace.startReplay(seconds);
  }
  function clearReplayChoice(){
    pickingCandle=false;
    pickedCandle=null;
    replayDay='';
    replayTime='';
    chartUrl='';
  }
  async function setMarket(change){
    const outcome=await change();
    if(outcome.ok)clearReplayChoice();
    return outcome;
  }
  function chooseReplayCandle(time){
    if(market.mode!=='current'||!bars.some(bar=>bar.time===time))
      return refused('Choose a complete candle from the current chart.');
    pickedCandle=time;
    replayDay=dayId(time);
    replayTime='';
    pickingCandle=false;
    return accepted();
  }
  function chartCandlePicked(encoded){
    let choice;
    try { choice=JSON.parse(encoded); } catch { return refused('Choose a candle on the current chart.'); }
    if (!pickingCandle || !sameChartContext(choice,workspace.snapshot().frame))
      return refused('The chart changed. Pick a candle from the displayed chart.');
    return chooseReplayCandle(choice.openTime);
  }
  function chooseReplayDay(day){
    const first=bars.find(bar=>dayId(bar.time)===day);
    return first ? chooseReplayCandle(first.time) : refused('Choose an available date.');
  }
  function setAppearance(field,value,allowed){
    if(!allowed.includes(value))return refused('Choose an available '+field+'.');
    const outcome=preferences.setAppearance(field,value);
    if(outcome.ok){
      if(field==='theme')theme=value;
      else layout=value;
    }
    return outcome;
  }
  function createChartLink(){
    const link=workspace.view.captureLink();
    if(market.mode!=='current'||!link?.range||!settings.chartLinkUrl)
      return refused('Open the current chart to get a chart link.');
    chartUrl=settings.chartLinkUrl(link);
    linkCopied=false;
    return accepted();
  }
  async function copyChartLink(){
    try { await navigator.clipboard.writeText(chartUrl); }
    catch { return refused('Copy the link from the Chart URL field.'); }
    linkCopied=true;
    return accepted();
  }
  function handlers(){
    const methods={
      instrument:v=>setMarket(()=>workspace.setSymbol(v)),timeframe:v=>setMarket(()=>workspace.setTimeframe(v)),
      drawings:()=>openPanel('Drawings'),replay:()=>openPanel('Replay'),scripts:()=>openPanel('Scripts'),simulation:()=>openPanel('Simulation'),appearance:()=>openPanel('View settings'),close:()=>openPanel(''),
      theme:v=>setAppearance('theme',v,['light','dark']),layout:v=>setAppearance('layout',v,['side','below']),
      chartLink:createChartLink,copyChartLink,
      draw:v=>workspace.draw(v),addLevel:()=>workspace.addLevel(),selectLevel,saveLevel,removeLevel:()=>workspace.removeLevel(),
      undo:()=>workspace.undo(),redo:()=>workspace.redo(),
      pickCandle:()=>{pickingCandle=true;return accepted()},
      candlePicked:chartCandlePicked,replayDay:chooseReplayDay,replayCandle:v=>chooseReplayCandle(Number(v)),
      startReplay:()=>setMarket(startReplay),step:()=>workspace.stepReplay(),play:()=>workspace.playReplay(),pause:()=>workspace.pauseReplay(),
      reset:()=>workspace.resetReplay(),restore:()=>workspace.restoreReplay(),current:()=>workspace.returnToCurrent(),
      template:v=>scripts.add(v),selectDraft:v=>library.dirty&&!canEditScripts?{ok:false,code:'DATA_UNAUTHORIZED',message:'Saving the draft requires scripts.write.'}:scripts.selectDraft(v),saveScript:()=>scripts.save(),removeScript:()=>scripts.remove(),
      run:()=>library.dirty&&!canEditScripts?{ok:false,code:'DATA_UNAUTHORIZED',message:'Saving the draft requires scripts.write.'}:scripts.run({inputs,rangeBars:Number(range)}),selectRun:v=>scripts.selectRun(v),selectPlot:v=>scripts.selectPlot(v),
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
      Promise.all([workspace.ready,scripts.ready]).then(async results=>{
        if(!alive)return;
        for(const result of results) if(result?.ok===false) warning=result.message||result.code;
        if(settings.initialChartLink && results[0]?.ok) {
          const link=settings.initialChartLink;
          const symbol=await dispatch('trading.instrument',{value:link.symbol});
          if(!alive)return;
          const timeframe=symbol.ok && await dispatch('trading.timeframe',{value:link.timeframe});
          if(!alive)return;
          if(!timeframe?.ok||!workspace.view.restoreLink(link))
            warning='This chart link does not match the available market data.';
        }
      }).catch(error=>{if(alive)warning=error.message});
    }catch(error){problem=error.message;}
    return ()=>{alive=false;dispatcher?.dispose();unsubMarket?.();unsubScripts?.();scripts?.dispose();workspace?.dispose()};
  });
  const dispatch=(id,input)=>dispatcher.execute(id,input);
  function changeText(field,value){
    if(field==='Price')price=value;
    if(field==='Note')note=value;
    if(field==='Start time (UTC)'){
      replayTime=value;
      pickedCandle=null;
      replayDay='';
      pickingCandle=false;
    }
    if(field==='Name'&&canEditScripts)scripts.edit({name:value});
    if(field==='Source'&&canEditScripts)scripts.edit({source:value});
    if(field==='Inputs')inputs=value;
    if(field==='Bars')range=value;
  }
  function handleKey(event){
    if(event.key==='Escape' && pickingCandle && !document.querySelector('[data-select-content][data-state="open"]')){
      pickingCandle=false;
    }else if(event.key==='Escape' && panel && !document.querySelector('[data-select-content][data-state="open"]')){
      void dispatch('trading.close',{value:''});
    }
  }
</script>

{#snippet controls(name)}
  <Fragment {plan} {name} {view} {dispatch}/>
{/snippet}
{#snippet field(label,text,widget='text')}
  <FormField formId={uid} field={{name:label,label,widget}} text={text??''} checked={false} disabled={['Name','Source'].includes(label)&&!canEditScripts} onText={changeText} onChecked={()=>{}}/>
{/snippet}

<section class="trading-workspace" class:theme-dark={theme==='dark'} class:below={layout==='below'} data-timeframe={market?.timeframe} aria-label={settings.title??'Trading workspace'} onkeydown={handleKey}>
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
      <ChartScope view={workspace.view} {preferences}>
        <div class="workspace-content">
          <section class="market-strip" aria-label="Market and tools">
            <div class="market-picker"><div class="instrument-picker">{@render controls('instrument')}</div><div class="timeframe-picker">{@render controls('timeframes')}</div></div>
            <div class="panel-toggles">{@render controls('panels')}</div>
          </section>
          {#if panel==='Simulation'}
            {#key JSON.stringify([market.symbol,market.timeframe])}
              <SimulationDesk {plan} config={settings} {instrument} timeframe={market.timeframe}
                drafts={library?.drafts ?? []}
                replayStart={market.mode==='replay'?market.instant:settings.simulation?.replayStart}
                close={()=>dispatch('trading.close',{value:''})}/>
            {/key}
          {:else}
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
                    <p>Pick a candle to start replay when it closes.</p>
                    {@render controls('pickcandle')}
                    {#if pickingCandle}<p role="status">Click a candle on the chart, or choose a date below.</p>{/if}
                    <div class="replay-date-picker" role="group" aria-label="Choose a candle by date">
                      <div role="group" aria-label="Candle date">
                        <span class="section-label">Candle date</span>
                        {@render controls('replaydays')}
                      </div>
                      {#if replayDay}
                        <div role="group" aria-label="Candle time">
                          <span class="section-label">Candle time</span>
                          {@render controls('replaycandles')}
                        </div>
                      {/if}
                    </div>
                    {#if pickedCandle!==null}
                      <p role="status" data-replay-selection>Selected candle · {utc(pickedCandle)}</p>
                    {:else if !replayTime.trim()}
                      <small>Start replay without a selection to begin at the earliest complete candle.</small>
                    {/if}
                    {@render controls('start')}
                    <details><summary>Enter a specific UTC time</summary>
                      {@render field('Start time (UTC)',replayTime)}
                      <small>Available {utc(market.start)} – {utc(market.horizon)}</small>
                    </details>
                    {@render controls('restore')}
                  {/if}
                {:else if panel==='View settings'}
                  <div role="group" aria-label="Theme"><span class="section-label">Theme</span>{@render controls('theme')}</div>
                  <div role="group" aria-label="Panel position"><span class="section-label">Panel position</span>{@render controls('layout')}</div>
                  {#if settings.chartLinkUrl && market.mode==='current'}
                    {@render controls('chartlink')}
                    {#if chartUrl}
                      <label>Chart URL<input class="vict-input chart-url" value={chartUrl} readonly onclick={event=>event.currentTarget.select()}/></label>
                      {@render controls('copychartlink')}
                      {#if linkCopied}<span role="status">Link copied</span>{/if}
                    {/if}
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
                    <small>{run.assumptions?.symbol} · {run.timeframe} · {run.rangeBars} bars · {utc(run.toTime)}</small>
                    {#if run.errorMessage}<p class="workspace-warning">{run.errorMessage}</p>{/if}
                    {#if run.stats}<dl class="run-stats">{#each Object.entries(run.stats) as [key,value]}
                      {#if typeof value==='number'}<div><dt>{key.replace(/([A-Z])/g,' $1')}</dt><dd>{number(value,Number.isInteger(value)?0:2)}</dd></div>{/if}
                    {/each}</dl>{/if}
                    {#if library.plotNames?.length}{@render controls('plots')}{/if}
                    <ScriptRunDetails {run}/>
                    <details><summary>Run assumptions</summary><dl class="compare-rows">
                      <dt>Range (UTC)</dt><dd>{utc(run.fromTime)} – {utc(run.toTime)}</dd>
                      <dt>Inputs</dt><dd>{formatValue(run.inputs)}</dd>
                      <dt>Fill model</dt><dd>{formatValue(run.assumptions?.fill)}</dd>
                      <dt>Engine</dt><dd>{formatValue(run.assumptions?.engine)}</dd>
                      <dt>Script revision</dt><dd>{run.draftRevision}</dd>
                    </dl></details>
                    <details><summary>Simulated fills ({run.trades?.length??0})</summary>
                      {#each run.trades??[] as trade}<p>{utc(trade.fillBarTime)} · {trade.side} {trade.size} at {trade.fillPrice}</p>
                      {:else}<p>No simulated fills in this run.</p>{/each}
                    </details>
                    <details><summary>Signals</summary>
                      {#each Object.entries(run.signals??{}) as [name,values]}
                        <p>{name} · {values.filter(value=>value===1).length} signals</p>
                      {:else}<p>No signals in this run.</p>{/each}
                    </details>
                    {#if view.comparisons.length}{@render controls('comparisons')}{/if}
                    {#if library.comparison}<details open><summary>Run comparison</summary>
                      {#if library.comparison.changedFields.length}
                        <dl class="compare-rows">{#each library.comparison.rows.filter(row=>row.changed) as row}
                          <div><dt>{row.field.replace(/([A-Z])/g,' $1')}</dt><dd>{formatValue(row.first)} → {formatValue(row.second)}</dd></div>
                        {/each}</dl>
                      {:else}<p>Inputs, execution assumptions and results match.</p>{/if}
                    </details>{/if}
                  {/if}
                {/if}
              </aside>
            {/if}
          </div>
          {/if}
          {#if warning || market.status==='failed' || library?.status==='failed'}
            <p class="workspace-warning" role="alert">{warning||market.message||library.message}</p>
          {/if}
        </div>
      </ChartScope>
    {/if}
  </ControlScope>
</section>
