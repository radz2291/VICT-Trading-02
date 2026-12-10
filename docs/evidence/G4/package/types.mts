import { readMarketFrame } from '@vict-trading/trading-kit';
import type {
  ScriptRecordPort,
  ScriptRuntime,
} from '@vict-trading/trading-kit';
import { createDecisionEvidenceStore } from '@vict-trading/trading-kit/decision-evidence';
import { createSimulation } from '@vict-trading/trading-kit/simulation';
import type {
  SimulationCommand,
  SimulationConfig,
  SimulationRuleCommand,
} from '@vict-trading/trading-kit/simulation';

declare const config: SimulationConfig;
declare const port: ScriptRecordPort;
declare const runtime: ScriptRuntime;
declare const rule: SimulationRuleCommand;

const simulation = createSimulation(config);
const store = createDecisionEvidenceStore({
  port,
  initialState: simulation.initialState(),
  capture: (state) => ({
    bars: readMarketFrame({
      source: { bars: [...config.sourceBars] },
      rules: {
        symbol: state.scope.symbol,
        baseTimeframe: state.scope.baseTimeframe,
      },
      asOf: state.asOf,
      granularity: state.scope.timeframe,
    }).bars,
  }),
  apply: (state, command: SimulationCommand | SimulationRuleCommand) =>
    command.kind === 'rule'
      ? simulation.applyRuleCommand(state, command, runtime)
      : simulation.apply(state, command),
});

void store.execute(rule);
