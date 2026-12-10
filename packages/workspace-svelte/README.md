# @vict-trading/workspace-svelte

Version 0.3.1 adds replay candle selection, persisted view preferences and script overlay restoration, plus saved rules and multiple sessions in the simulated account desk. Install the matching local `@vict-trading/trading-kit@0.4.1` archive. The package's `./controllers` export includes `createSimulationController`, with separate replay and generated-paper streams. Hosts can supply epoch-second seeds in `config.simulation.replayStart` and `paperStart`. Saved sessions retain their original seed and clock.

The stock `Simulation` action needs `simulation.inspect`. Each mode uses its own `simulation.replay.*` or `simulation.paper.*` grants for `read`, `trade`, `decide`, `note`, `rule`, `advance`, `finish`, and `retry`. Stock controls dispatch compiled actions through the host's grant-checked adapter. Order, rule, and decision writes use the kit's actual decision store, user-visible acknowledgements and recovery receipts. The injected storage must satisfy the kit's same-context single-writer contract.

The reusable presentation adapter registers a real financial chart as a VICT component and supplies stock button fragments. The consumer provides already capped, normalized frames, storage and its native action dispatcher. Install the packed `@vict-trading/chart-workspace@0.2.1`, this archive and the qualified Foundry UI packages.

## Mount a view

Create one `createChartView(frame)` per mounted chart and wrap its `DocumentHost` in `<ChartScope {view}>`. Compile with both `catalogDescriptors` and `chartDescriptor`. Mount using both `catalogImplementations` and `chartImplementation`. Use `chartNode(id, label, outputBinding)` in the UI document. `drawingButton(id, label, actionId, input, disabledExpression)` creates an editable `vict.catalog.button@1` occurrence.

The exported `ChartFrame` type names the public presentation data. Attach an exact `contextId` identifying the selected source, mode and replay or experiment snapshot. Supply `symbol`, `timeframe`, `bars`, optional visible `levels` and `selectedId`. Use a new frame or array when data changes. Feed frames with `view.setFrame(frame)`. Each overlay carries an exact context plus its series specification, points and markers. The adapter filters values to displayed candle times. The market-time provider owns gaps, clock capping and drawing provenance filtering.

The specialist emits a declared `drawingIntent` string on completed create/select/move gestures. Crosshair and drag previews remain local. For example, bind a native action input to `{type:'ref',path:'$output'}`. After the consumer's grant and contract check, call `applyDrawingIntent(workspace, frame, input.intent)` with its acknowledged `DrawingWorkspace`. The handler also accepts edit and remove commands with explicit visible IDs. Return its actual result to the caller. The workspace persists through the injected port. Hosts own authority, access checks and read acknowledgments.

The optional fourth argument to `chartNode` binds a boolean `enabled` and a `candlePicked` action output. While enabled, an ordinary candle click emits the displayed symbol, timeframe, context ID and candle open rather than invoking drawing. `createWorkspaceController().startReplayFromCandle(openTime)` checks that the displayed candle is complete before starting replay at its close.

Mount under your VICT control scope. Background, text, grid, border, focus, inherited fonts and the default overlay follow that scope. Set `--trading-rise`, `--trading-fall`, `--trading-level` and `--trading-chart-height` for financial roles and plot height, or override the frame's `presentation` fields. Set precision and minMove per instrument. Element attributes for `root` and `plot` preserve VICT selection and styling. Internal canvas primitives are renderer-owned.

For a chart-linked entry, persist `view.captureLink()` alongside the consumer's own record and reopen its market context before calling `view.restoreLink(link)`. The exported link records market identity and visible UTC range. Drawings remain in the workspace's storage. Each mounted view has independent chart events and teardown.
