import type {
  FillAssumptions,
  ScriptRuntime,
  Timeframe,
} from '@vict-trading/trading-kit';
import type {
  DecisionEvidenceRecord,
  DecisionEvidenceSnapshot,
  DecisionOpportunity,
} from '@vict-trading/trading-kit/decision-evidence';
import type {
  SimulationCommand,
  SimulationOrderInput,
  SimulationReceipt,
  SimulationRuleCommand,
  SimulationState,
} from '@vict-trading/trading-kit/simulation';
import type { ChartFrame, ChartView } from './index.js';
import type {
  WorkspaceInstrument,
  WorkspaceOptions,
} from './workspace-controller.js';

export type WorkspaceSimulationMode = 'replay' | 'paper';
export type WorkspaceRuleInputs = Record<string, string | number | boolean>;
export interface WorkspaceSimulationRule {
  draftId: string | null;
  name: string;
  scriptSource: string;
  inputs: WorkspaceRuleInputs;
  automatic: boolean;
}
export type WorkspaceSimulationOutcome =
  { ok: true; value?: unknown } | { ok: false; code: string; message: string };
export type SimulationOpportunity = DecisionOpportunity & {
  side: 'buy' | 'sell';
};

export interface SimulationControllerOptions {
  instrument: WorkspaceInstrument;
  storage: WorkspaceOptions['storage'];
  namespace: string;
  initialMode?: WorkspaceSimulationMode;
  timeframe?: Timeframe;
  /** Seed only for a new simulation replay bound to this instrument and timeframe. */
  replayStart?: number;
  /** Seed only for a new generated-fixture paper clock. */
  paperStart?: number;
  fill?: FillAssumptions;
  runtime?: ScriptRuntime;
  id?: () => string;
}

export interface SimulationSnapshot {
  session: number;
  latestSession: number;
  rule: WorkspaceSimulationRule;
  rulePins: Record<string, WorkspaceSimulationRule>;
  pendingRuleStep: boolean;
  mode: WorkspaceSimulationMode;
  status: 'loading' | 'ready' | 'saving' | 'failed';
  message: string;
  code: string | null;
  /** Status or chart observer failure, independent of the committed command outcome. */
  presentationProblem: { code: string; message: string } | null;
  state: SimulationState | null;
  decisions: DecisionEvidenceRecord[];
  receipts: SimulationReceipt[];
  pending: DecisionEvidenceSnapshot<
    SimulationState,
    SimulationCommand | SimulationRuleCommand,
    SimulationReceipt
  >['pending'];
  frame: ChartFrame;
  opportunity: SimulationOpportunity | null;
  expiredOpportunity: SimulationOpportunity | null;
  canSubmit: boolean;
  canAdvance: boolean;
  canFinish: boolean;
  horizon: number;
}

type Outcome = Promise<WorkspaceSimulationOutcome>;
export interface SimulationController {
  view: ChartView;
  ready: Outcome;
  snapshot(): SimulationSnapshot;
  subscribe(listener: (snapshot: SimulationSnapshot) => void): () => void;
  setMode(mode: WorkspaceSimulationMode): Outcome;
  selectSession(number: number): Outcome;
  newSession(options?: { replayStart?: number }): Outcome;
  take(order: SimulationOrderInput): Outcome;
  decline(): Outcome;
  missed(): Outcome;
  note(text: string): Outcome;
  saveRule(request: WorkspaceSimulationRule): Outcome;
  runRule(request?: {
    scriptSource: string;
    inputs: WorkspaceRuleInputs;
    draftId?: string | null;
    name?: string;
    automatic?: boolean;
  }): Outcome;
  advance(options?: { allowRule?: boolean }): Outcome;
  finish(): Outcome;
  retryPending(options?: {
    allowRule?: boolean;
    allowAdvance?: boolean;
  }): Outcome;
  dispose(): void;
}

export declare function createSimulationController(
  options: SimulationControllerOptions,
): SimulationController;
