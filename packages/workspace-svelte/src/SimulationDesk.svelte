<script>
  import { onDestroy, untrack } from 'svelte';
  import { FormField } from '@victframework/ui-svelte';
  import Fragment from './Fragment.svelte';
  import ChartScope from './ChartScope.svelte';
  import { createWorkspaceDispatch } from './commands.js';
  import { createSimulationController } from './simulation-controller.js';
  import {
    simulationActions,
    commandName,
    packetKey,
    modes,
  } from './simulation-declarations.js';
  import './simulation.css';

  let {
    plan,
    config,
    instrument,
    timeframe,
    replayStart,
    close,
    drafts = [],
  } = $props();
  const uid = $props.id();
  let controller = $state.raw(),
    snapshot = $state.raw(),
    active = $state(''),
    busy = $state(false),
    warning = $state('');
  let side = $state('buy'),
    quantity = $state('1'),
    stop = $state(''),
    target = $state(''),
    observation = $state('');
  let ruleSource = $state(
      "function onBar(bar, api) {\n  if (api.state().position === 0) api.order('buy', 1);\n}",
    ),
    ruleInputs = $state('{}');
  let ruleName = $state('Custom rule'),
    ruleDraft = $state(''),
    schedule = $state('manual'),
    selectedSession = $state('1');
  let ruleStamp = '',
    sessionStamp = '';
  const savedDrafts = $derived(
    config.permissions && !config.permissions.includes('scripts.read')
      ? []
      : drafts,
  );
  const draftOptions = $derived([
    { value: 'custom', label: 'Custom rule' },
    ...savedDrafts.map((d) => ({ value: 'draft:' + d.id, label: d.name })),
    ...(snapshot?.rule.draftId &&
    !savedDrafts.some((d) => d.id === snapshot.rule.draftId)
      ? [
          {
            value: 'draft:' + snapshot.rule.draftId,
            label: snapshot.rule.name + ' (pinned copy)',
          },
        ]
      : []),
  ]);
  let unsubscribe,
    disposed = false;
  const state = $derived(snapshot?.state);
  $effect(() => {
    const next = snapshot;
    if (!next?.state) return;
    const session = next.state.executionId;
    const stamp = JSON.stringify([session, next.rule]);
    if (stamp !== ruleStamp) {
      ruleStamp = stamp;
      ruleName = next.rule.name;
      ruleSource = next.rule.scriptSource;
      ruleInputs = JSON.stringify(next.rule.inputs);
      schedule = next.rule.automatic ? 'auto' : 'manual';
      ruleDraft = next.rule.draftId ?? '';
    }
    if (session !== sessionStamp) {
      sessionStamp = session;
      selectedSession = String(next.session);
    }
  });
  const scope = $derived(state?.scope);
  const frame = $derived(snapshot?.frame);
  const last = $derived(frame?.bars?.at(-1));
  const opp = $derived(snapshot?.opportunity);
  const modeName = (mode) =>
    mode === 'paper' ? 'Paper simulation' : 'Replay simulation';
  const time = (epoch) =>
    Number.isFinite(epoch)
      ? new Date(epoch * 1000).toISOString().slice(0, 16).replace('T', ' ') +
        ' UTC'
      : '—';
  const px = (n, digits = instrument.precision ?? 2) =>
    Number.isFinite(n)
      ? n.toLocaleString('en-US', {
          minimumFractionDigits: digits,
          maximumFractionDigits: digits,
        })
      : '—';
  const money = (n) => px(n, 2);
  const ok = () => ({ ok: true });
  const fail = (code, message) => ({ ok: false, code, message });
  const stamp = (s) =>
    s
      ? JSON.stringify([
          s.scope.mode,
          s.scope.accountId,
          s.scope.streamId,
          s.scope.symbol,
          s.scope.timeframe,
          s.scope.sourceRevision,
          s.executionId,
          s.asOf,
        ])
      : '';
  const view = $derived.by(() => {
    const v = {};
    for (const mode of modes) {
      v[mode + 'selected'] = active === mode;
      v[mode + 'unavailable'] =
        busy || (active === mode && !!state && snapshot?.status !== 'failed');
      for (const op of Object.keys(simulationActions)) {
        const key = packetKey(mode, op);
        const packet = { op, mode, stamp: stamp(state) };
        if (op === 'order' || op === 'take')
          Object.assign(packet, {
            side: op === 'take' ? opp?.side : side,
            quantity,
            stop,
            target,
          });
        if (op === 'take' || op === 'decline')
          packet.opportunityId = opp?.id ?? null;
        if (op === 'missed')
          packet.opportunityId = snapshot?.expiredOpportunity?.id ?? null;
        if (op === 'note') packet.text = observation;
        if (op === 'rule' || op === 'saverule')
          Object.assign(packet, {
            source: ruleSource,
            inputs: ruleInputs,
            name: ruleName,
            draftId: ruleDraft || null,
            automatic: schedule === 'auto',
          });
        if (op === 'session') packet.select = Number(selectedSession);
        const pending = !!snapshot?.pending || !!snapshot?.pendingRuleStep;
        v[key] = JSON.stringify(packet);
        v[key + 'disabled'] =
          busy ||
          !state ||
          active !== mode ||
          (op === 'retry' ? !pending : op !== 'session' && pending) ||
          (state?.finished && !['session', 'new', 'retry'].includes(op)) ||
          (op === 'new' &&
            (!state?.finished ||
              snapshot?.session !== snapshot?.latestSession)) ||
          ((op === 'take' || op === 'decline') && !opp) ||
          (op === 'step' && !snapshot?.canAdvance) ||
          (['take', 'order', 'rule'].includes(op) && !snapshot?.canSubmit) ||
          (op === 'missed' && !snapshot?.expiredOpportunity);
      }
    }
    return v;
  });

  async function open(mode) {
    if (busy) return fail('BUSY', 'Wait for the current simulation command.');
    busy = true;
    try {
      if (!controller) {
        controller = createSimulationController({
          instrument,
          timeframe,
          storage: config.storage,
          namespace: config.namespace,
          fill: config.fill,
          initialMode: mode,
          replayStart,
          paperStart: config.simulation?.paperStart,
        });
        unsubscribe = controller.subscribe((next) => {
          if (!disposed) snapshot = next;
        });
        const ready = await controller.ready;
        if (ready?.ok === false) {
          active = mode;
          return ready;
        }
      }
      if (disposed) return fail('WORKSPACE_CLOSED', 'Simulation has closed.');
      const result = await controller.setMode(mode);
      if (!disposed) {
        active = mode;
        observation = '';
        stop = '';
        target = '';
      }
      return result?.ok === false ? result : ok();
    } finally {
      busy = false;
    }
  }
  function orderInput(value) {
    if (
      !['buy', 'sell'].includes(value.side) ||
      typeof value.quantity !== 'string' ||
      !value.quantity.trim() ||
      !Number.isFinite(Number(value.quantity)) ||
      Number(value.quantity) <= 0
    )
      throw Error('Enter a positive quantity and choose Buy or Sell.');
    const order = { side: value.side, size: Number(value.quantity) };
    for (const key of ['stop', 'target']) {
      if (typeof value[key] !== 'string') throw Error('Price must be numeric.');
      if (value[key].trim()) {
        if (!Number.isFinite(Number(value[key])) || Number(value[key]) <= 0)
          throw Error('Enter a positive ' + key + ' price.');
        order[key] = Number(value[key]);
      }
    }
    return order;
  }
  async function command(mode, op, raw) {
    if (disposed || !controller || !active || busy)
      return fail(
        'SIMULATION_UNAVAILABLE',
        'Select an available simulated account.',
      );
    let value;
    try {
      value = JSON.parse(raw);
    } catch {
      return fail('INVALID_INPUT', 'Invalid simulation command.');
    }
    const current = controller.snapshot();
    if (
      !value ||
      value.op !== op ||
      value.mode !== mode ||
      active !== mode ||
      current.state?.scope.mode !== mode ||
      value.stamp !== stamp(current.state)
    )
      return fail(
        'SCOPE_MISMATCH',
        'This command belongs to a different simulated account or candle.',
      );
    if (
      (op === 'take' || op === 'decline') &&
      (!current.opportunity || current.opportunity.id !== value.opportunityId)
    )
      return fail(
        'STALE_OPPORTUNITY',
        'This opportunity is no longer available.',
      );
    if (
      op === 'missed' &&
      (!current.expiredOpportunity ||
        current.expiredOpportunity.id !== value.opportunityId)
    )
      return fail(
        'STALE_OPPORTUNITY',
        'This expired opportunity is no longer available.',
      );
    busy = true;
    try {
      switch (op) {
        case 'session':
          return await controller.selectSession(value.select);
        case 'new':
          return await controller.newSession({ replayStart });
        case 'step':
          return await controller.advance({
            allowRule:
              !config.permissions ||
              config.permissions.includes('simulation.' + mode + '.rule'),
          });
        case 'finish':
          return await controller.finish();
        case 'retry':
          return await controller.retryPending({
            allowRule:
              !config.permissions ||
              config.permissions.includes('simulation.' + mode + '.rule'),
            allowAdvance:
              !config.permissions ||
              config.permissions.includes('simulation.' + mode + '.advance'),
          });
        case 'note': {
          if (typeof value.text !== 'string' || !value.text.trim())
            return fail('INVALID_INPUT', 'Enter an observation first.');
          const result = await controller.note(value.text.trim());
          if (result.ok) observation = '';
          return result;
        }
        case 'saverule':
        case 'rule': {
          let inputs;
          try {
            inputs = JSON.parse(value.inputs);
          } catch {
            return fail('INVALID_INPUT', 'Rule inputs must be valid JSON.');
          }
          if (
            !inputs ||
            typeof inputs !== 'object' ||
            Array.isArray(inputs) ||
            typeof value.source !== 'string' ||
            !value.source.trim()
          )
            return fail(
              'INVALID_INPUT',
              'Enter rule source and a JSON object for its inputs.',
            );
          const pinned = {
            scriptSource: value.source,
            inputs,
            name: value.name,
            draftId: value.draftId,
            automatic: value.automatic,
          };
          if (
            pinned.draftId &&
            !savedDrafts.some(
              (d) => d.id === pinned.draftId && d.source === pinned.scriptSource,
            ) &&
            !(
              current.rule.draftId === pinned.draftId &&
              current.rule.scriptSource === pinned.scriptSource
            )
          )
            return fail(
              'SCRIPT_CHANGED',
              'The saved draft changed. Select it again or edit a custom copy.',
            );
          return op === 'saverule'
            ? await controller.saveRule(pinned)
            : await controller.runRule(pinned);
        }
        case 'decline':
          return await controller.decline();
        case 'missed':
          return await controller.missed();
        case 'take':
        case 'order': {
          let request;
          try {
            request = orderInput(value);
          } catch (error) {
            return fail('INVALID_INPUT', error.message);
          }
          if (op === 'take' && request.side !== current.opportunity.side)
            return fail(
              'INVALID_INPUT',
              'The selected side differs from the detector.',
            );
          return await controller.take(request);
        }
        default:
          return fail('ACTION_UNDECLARED', 'Unknown simulation action.');
      }
    } finally {
      busy = false;
    }
  }
  function makeHandlers() {
    const handlers = {};
    for (const mode of modes) {
      handlers['trading.' + commandName(mode, 'open')] = () => open(mode);
      for (const op of Object.keys(simulationActions))
        handlers['trading.' + commandName(mode, op)] = (raw) =>
          command(mode, op, raw);
    }
    return handlers;
  }
  const port = untrack(() =>
    createWorkspaceDispatch({
      plan,
      handlers: makeHandlers(),
      permissions: config.permissions,
      onResult: (id, result) => {
        if (disposed) return;
        warning = result.ok ? '' : result.message || result.code;
        config.onActionResult?.(id, result);
      },
    }),
  );
  const dispatch = (id, input) =>
    id === 'trading.close' ? close() : port.execute(id, input);
  onDestroy(() => {
    disposed = true;
    port.dispose();
    unsubscribe?.();
    controller?.dispose();
  });
  function change(name, value) {
    if (name === 'Side') side = value;
    if (name === 'Quantity') quantity = value;
    if (name === 'Stop price') stop = value;
    if (name === 'Target price') target = value;
    if (name === 'Observation') observation = value;
    if (name === 'Simulation session') selectedSession = value;
    if (name === 'Saved script') {
      ruleDraft = value.startsWith('draft:') ? value.slice(6) : '';
      const draft = savedDrafts.find((item) => item.id === ruleDraft);
      if (draft) {
        ruleName = draft.name;
        ruleSource = draft.source;
      }
    }
    if (name === 'Rule name') ruleName = value;
    if (name === 'Rule schedule') schedule = value;
    if (name === 'Rule source') {
      ruleSource = value;
      ruleDraft = '';
    }
    if (name === 'Rule inputs') ruleInputs = value;
  }
</script>

{#snippet controls(name)}<Fragment {plan} {name} {view} {dispatch}/>{/snippet}
{#snippet field(name,value,widget='text',options=undefined)}
  <FormField formId={uid} field={{name,label:name,widget,options:name==='Side'?[{value:'buy',label:'Buy'},{value:'sell',label:'Sell'}]:options}}
    text={value} checked={false} onText={change} onChecked={()=>{}}/>
{/snippet}

<section class="simulation-desk" aria-label="Simulation" data-simulation-mode={active||'choose'}>
  <header class="simulation-header">
    <div><h2>Simulation</h2><p>{instrument.name??instrument.symbol} · {timeframe} · Generated candles</p></div>
    <div class="simulation-switch">{@render controls('simulationmode')}{@render controls('closepanel')}</div>
  </header>
  {#if warning || snapshot?.status==='failed'}<p class="workspace-warning" role="alert">{warning||snapshot.message}</p>{/if}
  {#if snapshot?.presentationProblem}<p class="workspace-warning" role="alert">{snapshot.presentationProblem.message}</p>{/if}
  {#if !active || !state || state.scope.mode!==active}
    <div class="simulation-choice"><h3>Choose a simulated account</h3><p>Replay follows a historical session. Paper uses a separate fixture clock and balance.</p></div>
  {:else}
    <div class="simulation-layout">
      <div class="sim-main">
        <article class="chart-card">
          <header class="quote-header"><div><p class="market-name">{scope.symbol} <span> / {scope.timeframe}</span></p><div class="market-price">{px(last?.close)}</div></div>
            <div class="sim-clock"><strong>{modeName(active)}</strong><time data-simulation-clock={state.asOf}>{time(state.asOf)}</time></div>
          </header>
          <div class="sim-transport"><span>{state.finished?'Session finished':'Candle close'}</span>{@render controls(active+'clock')}</div>
          {#key state.executionId}
            <ChartScope view={controller.view}><div class="chart-region">{@render controls('simulationchart')}</div></ChartScope>
          {/key}
          <footer class="chart-footer"><span data-account={scope.accountId}>{active==='paper'?'Paper fixture account':'Replay fixture account'}</span><span>{frame?.bars?.length??0} visible candles</span></footer>
        </article>
        <section class="sim-ledger" aria-label="Simulation ledger">
          <h3>Account &amp; activity</h3>
          <dl class="sim-metrics"><div><dt>Position</dt><dd data-position={state.position}>{state.position}</dd></div><div><dt>Average entry</dt><dd>{state.position?px(state.avgPrice):'—'}</dd></div><div><dt>Cash</dt><dd>{money(state.cash)}</dd></div></dl>
          {#if state.protection}<p data-protection>Active protection · Stop {px(state.protection.stop)} · Target {px(state.protection.target)}</p>{/if}
          <h4>Orders ({state.orders.length})</h4>
          {#each [...state.orders].reverse() as order (order.id)}
            <div class="sim-record" data-order-status={order.status}><strong>{order.side} {order.size} · {order.status}</strong><span>{order.origin==='rule'?'Mechanical rule':'Manual entry'} · {time(order.signalBarTime)}</span>
              <small>Stop {px(order.stop)} · Target {px(order.target)}{order.reason?' · '+order.reason:''}</small></div>
          {:else}<p>No simulated orders.</p>{/each}
          <h4>Fills ({state.fills.length})</h4>
          {#each [...state.fills].reverse() as fill (fill.id)}
            <div class="sim-record" data-fill-reason={fill.reason}><strong>{fill.reason} · {fill.side} {fill.size} at {px(fill.fillPrice)}</strong><span>{time(fill.fillBarTime)} · Position {fill.positionAfter}</span>
              <small>Spread cost {money(fill.spreadCost)} · Slippage cost {money(fill.slippageCost)} · Commission {money(fill.commission)}</small></div>
          {:else}<p>No fills yet.</p>{/each}
          <h4>Decisions ({snapshot.decisions?.length??0})</h4>
          {#each [...(snapshot.decisions??[])].reverse() as decision (decision.id)}
            <div class="sim-record" data-decision-kind={decision.kind}><strong>{decision.kind==='manual-note'?'Manual observation':decision.kind}</strong>
              <span>{time(decision.context.asOf)} · {decision.origin??(decision.opportunity?'Detector':'Manual')}</span>
              {#if decision.note}<p>{decision.note}</p>{/if}
              {#if decision.opportunity}<small>{decision.opportunity.detector.id} · {decision.opportunity.detector.revision}</small>{/if}
            </div>
          {:else}<p>No decisions recorded.</p>{/each}
        </section>
      </div>
      <aside class="sim-actions" aria-label="Simulated decisions">
        <header><h3>{modeName(active)}</h3><p>Fixture account · {scope.symbol} · Session {snapshot.session}</p></header>
        {#if snapshot.latestSession>1}
          <section>{#if snapshot.latestSession<=100}{@render field('Simulation session',selectedSession,'select',Array.from({length:snapshot.latestSession},(_,i)=>({value:String(i+1),label:'Session '+(i+1)+(i+1<snapshot.latestSession?' · finished':' · latest')})))}{:else}{@render field('Simulation session',selectedSession,'number')}<p>Sessions 1–{snapshot.latestSession}</p>{/if}{@render controls(active+'session')}</section>
        {/if}
        {#if state.finished && snapshot.session===snapshot.latestSession}{@render controls(active+'new')}{/if}
        {#if snapshot.pending || snapshot.pendingRuleStep}<div class="workspace-warning">An unfinished command is waiting for recovery.{@render controls(active+'retry')}</div>{/if}
        {#if !state.finished}
          <div class="sim-order-fields">{@render field('Side',side,'select')}{@render field('Quantity',quantity)}{@render field('Stop price',stop)}{@render field('Target price',target)}</div>
          {@render controls(active+'order')}
          <section><h4>Detected opportunity</h4>
            {#if opp}<p data-opportunity-side={opp.side}>{opp.side.toUpperCase()} · {opp.detector.id}</p><small>Detected {time(opp.detectedAt)} · Expires {time(opp.expiresAt)}</small>
              {@render controls(active+'opportunity')}
            {:else}<p>No actionable opportunity on this closed candle.</p>{/if}
          </section>
          {#if snapshot.expiredOpportunity}
            <details><summary>Expired opportunity</summary><p>{snapshot.expiredOpportunity.side.toUpperCase()} · {time(snapshot.expiredOpportunity.detectedAt)}</p>{@render controls(active+'expired')}</details>
          {/if}
          <section>{@render field('Observation',observation)}{@render controls(active+'observation')}</section>
          <details><summary>Mechanical rule</summary>
            {@render field('Saved script',ruleDraft?'draft:'+ruleDraft:'custom','select',draftOptions)}
            {@render field('Rule name',ruleName)}
            {@render field('Rule source',ruleSource,'json')}{@render field('Rule inputs',ruleInputs,'json')}
            {@render field('Rule schedule',schedule,'select',[{value:'manual',label:'On demand'},{value:'auto',label:'After each candle advance'}])}
            {@render controls(active+'rule')}
            <p data-rule-name={snapshot.rule.name}>Saved rule · {snapshot.rule.name} · {snapshot.rule.automatic?'After each candle advance':'On demand'}</p>
          </details>
        {/if}
        <details open><summary>Execution assumptions</summary><dl class="compare-rows">
          <dt>Model</dt><dd>{state.modelId} · {state.fill.model}</dd>
          <dt>Spread / slippage / commission</dt><dd>{state.fill.spread} / {state.fill.slippage} / {state.fill.commission}</dd>
          <dt>Starting cash</dt><dd>{money(state.fill.startingCash)}</dd>
        </dl><p>Orders wait for the next complete candle. A gap through the stop uses the opening price. If one candle touches both levels, the stop fills first.</p></details>
        <details><summary>Account and source</summary><dl class="compare-rows scope-details">
          <dt>Account</dt><dd>{scope.accountId}</dd><dt>Stream</dt><dd>{scope.streamId}</dd><dt>Source revision</dt><dd>{scope.sourceRevision}</dd>
        </dl></details>
        <details><summary>Execution receipts ({state.receipts.length})</summary>{#each [...state.receipts].reverse() as r (r.commandId)}
          {@const pin=snapshot.rulePins[r.commandId.split(':')[1]]}
          <div class="sim-record" data-receipt={r.kind}><strong>{r.reason}</strong><small>{time(r.asOf)} · {r.commandId}</small>
            {#if pin}<details><summary>Pinned rule · {pin.name}</summary><pre>{pin.scriptSource}</pre><small>Inputs · {JSON.stringify(pin.inputs)}</small></details>{/if}
          </div>
        {/each}</details>
        {#if !state.finished}<details><summary>End simulation</summary><p>Finish advances to the fixture horizon, processes eligible fills and marks any remaining pending orders unfilled.</p>{@render controls(active+'finish')}</details>{/if}
      </aside>
    </div>
  {/if}
</section>
