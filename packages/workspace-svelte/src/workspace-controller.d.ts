import type {
  Bar,
  MutationResult,
  PriceLevel,
} from '@vict-trading/chart-workspace';
import type { MissingInterval, Timeframe } from '@vict-trading/trading-kit';
import type { ChartView, ChartFrame } from './index.js';

export interface WorkspaceInstrument {
  symbol: string;
  /** Immutable dataset revision or source ID pinned to an immutable fixture. */
  sourceId: string;
  bars: Bar[];
  baseTimeframe?: Timeframe;
  precision?: number;
  minMove?: number;
}

export interface WorkspaceOptions {
  instruments: WorkspaceInstrument[];
  namespace: string;
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  initialSymbol?: string;
  initialTimeframe?: Timeframe;
  playbackMs?: number;
  scheduler?: {
    setTimeout(callback: () => void, delay: number): any;
    clearTimeout(handle: any): void;
  };
}

export interface WorkspaceSnapshot {
  symbol: string;
  timeframe: Timeframe;
  mode: 'current' | 'replay';
  frame: ChartFrame;
  levels: PriceLevel[];
  selectedId: string | null;
  selectedLevel: PriceLevel | null;
  initialized: boolean;
  canUndo: boolean;
  canRedo: boolean;
  instant: number | null;
  start: number | null;
  horizon: number | null;
  stepIndex: number;
  playing: boolean;
  missing: MissingInterval[];
  status: 'loading' | 'saving' | 'ready' | 'failed';
  message: string;
  code: string | null;
}

type Outcome = Promise<MutationResult>;
export interface WorkspaceController {
  view: ChartView;
  ready: Outcome;
  snapshot(): WorkspaceSnapshot;
  subscribe(listener: (value: WorkspaceSnapshot) => void): () => void;
  getScriptContext(): {
    symbol: string;
    timeframe: Timeframe;
    contextId: string;
    mode: 'replay' | 'current';
    asOf: number | null;
    sourceBars: Bar[];
    baseTimeframe: Timeframe;
  };
  setOverlays(overlays: NonNullable<ChartFrame['overlays']>): void;
  setSymbol(symbol: string): Outcome;
  setTimeframe(timeframe: string): Outcome;
  draw(encodedIntent: string): Outcome;
  addLevel(price?: number): Outcome;
  editLevel(price: number, note?: string): Outcome;
  removeLevel(): Outcome;
  undo(): Outcome;
  redo(): Outcome;
  startReplay(instant?: number): Outcome;
  /** Start at the close of the chosen completed candle in the current chart frame. */
  startReplayFromCandle(openTime: number): Outcome;
  stepReplay(): Outcome;
  playReplay(): Outcome;
  pauseReplay(): Outcome;
  resetReplay(): Outcome;
  restoreReplay(): Outcome;
  returnToCurrent(): Outcome;
  dispose(): void;
}
export declare function createWorkspaceController(
  options: WorkspaceOptions
): WorkspaceController;
