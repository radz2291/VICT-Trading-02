# Replay drawing and candle selection checks

Implementation `7f037ab1d90d8d17e6a5619ccf838a4d63dc1d61` on `codex/vtrade-g4-replay-coverage`, based on `6cec310`. These are package and controller checks for the G4 repair candidate. The integrated app and independent gate verdict belong to the G4 verifier.

| Claim | Executed evidence |
| --- | --- |
| A completed chart candle can supply the replay start | The workspace test selected the second hourly candle by its open at 3600 seconds. The clock moved to its close at 7200 and the chart exposed only the first two hourly bars. Invalid timestamps, an obsolete timeframe, a gap and an incomplete final aggregate all refused without a write. |
| Choosing a chart candle preserves simulated trading decisions | A simulation controller submitted a buy decision through the G4 API using the same storage and namespace. Its persisted decision record remained byte-identical after selecting a chart candle and after a second selection was refused in active replay. |
| Replay drawings retain their values at past closes | The kit created, edited, moved, removed, undid and redid a level at five different replay closes. The test queried intermediate closes and step cutoffs, checking the exact visible price, note and original creation stamp. |
| Undo and redo survive reload | Fresh kit and workspace instances restored previously saved history, redid a removal and undid an edit. An edit on a new branch cleared the redo stack after reload. Current-mode levels remained isolated. |
| A failed or pending mutation cannot leak into the chart | A deliberately delayed port mutated the candidate record, then refused it. Public values, history and persisted bytes retained the committed values. A queued undo ran against the last successful edit. Corrupt history was refused on read. |
| Older replay records remain usable | A version-one record with stamped levels and no history restored at its saved clock. Its first new edit created reversible history. The original value remained available from the original creation time. Undo covers new changes only, as earlier edit operations were never recorded. |

## Reproduction

From the repository root, install the locked kit build dependencies and run:

```powershell
npm.cmd ci --prefix packages/trading-kit --ignore-scripts --offline
npm.cmd run check --prefix packages/trading-kit
npm.cmd run build --prefix packages/trading-kit
node --test packages/trading-kit/test/*.test.mjs
```

Pack the built kit into a temporary directory and install that artifact in the workspace peer environment before running the workspace suite. The run used the checked-in chart-workspace 0.2.0 and Foundry 0.4.0-rc.1 archives, Svelte 5.57.0 and QuickJS 0.32.0.

```powershell
$stage = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ([guid]::NewGuid()))
npm.cmd pack ./packages/trading-kit --ignore-scripts --pack-destination $stage.FullName
$kit = (Get-ChildItem $stage.FullName -Filter *.tgz).FullName
$foundry = (Get-ChildItem docs/evidence/G3-R/foundry/fixture/vendor/*.tgz).FullName
$chart = (Get-Item packages/chart-workspace/vict-trading-chart-workspace-0.2.0.tgz).FullName
npm.cmd install --prefix packages/workspace-svelte --ignore-scripts --offline --no-fund --no-audit --no-save --package-lock=false $foundry $chart $kit svelte@5.57.0 quickjs-emscripten@0.32.0 zod@3.25.76
node --test packages/workspace-svelte/test/*.test.mjs
```

Observed results: TypeScript check and build succeeded, all 46 kit tests and all 18 workspace tests passed. Four kit tests cover replay drawing history directly, and three workspace tests cover chart candle selection and replay drawing editing. No packages were published.
