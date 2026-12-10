import type {
  Bar,
  BacktestConfig,
  ScriptDraft,
  StoredScriptRun,
  Timeframe,
} from '@vict-trading/trading-kit';
import type { ChartFrame } from './index.js';

export type ScriptTemplate = 'SMA' | 'EMA' | 'RSI' | 'Script';
type Outcome<T = undefined> =
  { ok: true; value: T } | { ok: false; code: string; message: string };
export interface ScriptComparison {
  firstId: string;
  secondId: string;
  changedFields: string[];
  rows: { field: string; first: unknown; second: unknown; changed: boolean }[];
}
export interface ScriptState {
  drafts: ScriptDraft[];
  selectedDraftId: string | null;
  buffer: ScriptDraft | null;
  dirty: boolean;
  editorOpen: boolean;
  runs: StoredScriptRun[];
  selectedRun: StoredScriptRun | null;
  activePlot: string;
  plotNames: string[];
  comparison: ScriptComparison | null;
  status: string;
  message: string;
  busy: boolean;
  running: boolean;
  templates: ScriptTemplate[];
}
export interface ScriptChartContext {
  symbol: string;
  timeframe: Timeframe;
  contextId: string;
  mode: 'current' | 'replay';
  asOf: number;
  baseTimeframe: Timeframe;
  sourceBars: Bar[];
}
export interface ScriptWorkspaceView {
  subscribe(listener: () => void): () => void;
  getScriptContext(): ScriptChartContext | null;
  snapshot(): { frame: ChartFrame };
  setOverlays(overlays: NonNullable<ChartFrame['overlays']>): void;
}
export interface ScriptController {
  readonly ready: Promise<Outcome>;
  /** Settles after validating persisted plot origins for the current chart context. */
  whenPlotsRestored(): Promise<void>;
  snapshot(): ScriptState;
  subscribe(listener: (s: ScriptState) => void): () => void;
  dispose(): void;
  reload(): Promise<Outcome>;
  selectDraft(id: string): Promise<Outcome>;
  add(template?: ScriptTemplate): Promise<Outcome<string>>;
  edit(patch: { name?: string; source?: string }): Outcome;
  save(): Promise<Outcome>;
  open(): Outcome;
  hide(): Promise<Outcome>;
  remove(): Promise<Outcome>;
  run(options?: {
    inputs?: string | BacktestConfig['inputs'];
    rangeBars?: number;
  }): Promise<Outcome<string | undefined>>;
  selectRun(id: string): Outcome;
  selectPlot(name: string): Outcome;
  compare(firstId: string, secondId: string): Outcome<ScriptComparison>;
}
export function createScriptController(options: {
  workspace: ScriptWorkspaceView;
  storage: {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
  };
  namespace: string;
  fill?: BacktestConfig['fill'];
  now?: () => number;
  id?: () => string;
}): ScriptController;
