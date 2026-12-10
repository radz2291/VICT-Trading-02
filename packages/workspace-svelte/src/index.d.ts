import type { Component, Snippet } from 'svelte';
import type {
  Bar,
  ChartPresentation,
  DrawingWorkspace,
  MutationResult,
  OverlayMarker,
  OverlayPoint,
  OverlaySpec,
  PriceLevel,
} from '@vict-trading/chart-workspace';
import type {
  UiExtensionDescriptor,
  UiOutputBinding,
  UiExpression,
  UiNode,
} from '@victframework/ui';
import type { UiSvelteComponentImplementation } from '@victframework/ui-svelte';

export interface ChartContext {
  symbol: string;
  timeframe: string;
  /** Distinguishes data/source and current vs replay snapshot. */
  contextId: string;
}
export interface ChartFrame extends ChartContext {
  bars: Bar[];
  levels?: PriceLevel[];
  selectedId?: string | null;
  presentation?: Partial<ChartPresentation>;
  overlays?: {
    context: ChartContext;
    spec: OverlaySpec;
    points: OverlayPoint[];
    markers?: OverlayMarker[];
  }[];
}
export interface ChartLink extends ChartContext {
  version: 1;
  range: { from: number; to: number } | null;
}
export interface ChartView {
  subscribe(callback: (frame: ChartFrame) => void): () => void;
  setFrame(frame: ChartFrame): void;
  captureLink(): ChartLink | null;
  restoreLink(link: ChartLink): boolean;
}
export declare function createChartView(initialFrame: ChartFrame): ChartView;
export declare function applyDrawingIntent(
  workspace: DrawingWorkspace,
  frame: ChartFrame,
  encoded: unknown,
): MutationResult | Promise<MutationResult>;
export declare function sameChartContext(
  a: ChartContext | undefined,
  b: ChartContext | undefined,
): boolean;
export declare const ChartScope: Component<{
  view: ChartView;
  children: Snippet;
}>;
export declare const chartDescriptor: UiExtensionDescriptor;
export declare const chartImplementation: UiSvelteComponentImplementation;
export declare function chartNode(
  id: string,
  label: string,
  drawingIntent?: UiOutputBinding,
  selection?: { enabled: UiExpression; output: UiOutputBinding },
): UiNode;
export declare function drawingButton(
  id: string,
  label: string,
  actionId: string,
  input?: Record<string, UiExpression>,
  disabled?: UiExpression,
): UiNode;
export { createWorkspaceController } from './workspace-controller.js';
export { createScriptController } from './script-controller.js';
export type * from './workspace-controller.js';
export type * from './script-controller.js';
export { createSimulationController } from './simulation-controller.js';
export type * from './simulation-controller.js';
import type {
  WorkspaceOptions,
  WorkspaceInstrument,
} from './workspace-controller.js';
import type { UiDocument } from '@victframework/ui';
import type { ApplicationPlan } from '@victframework/application';
export interface TradingWorkspaceConfig extends WorkspaceOptions {
  instruments: (WorkspaceInstrument & { name?: string })[];
  title?: string;
  sourceLabel?: string;
  layout?: 'side' | 'below';
  theme?: 'light' | 'dark';
  initialChartLink?: ChartLink;
  chartLinkUrl?: (link: ChartLink) => string;
  permissions?: string[];
  fill?: import('@vict-trading/trading-kit').FillAssumptions;
  simulation?: { replayStart?: number; paperStart?: number };
  configureDocuments?: (documents: UiDocument[]) => UiDocument[] | void;
  onActionResult?: (
    id: string,
    result: { ok: boolean; code?: string; message?: string },
  ) => void;
}
export declare const TradingWorkspace: Component<{
  config: TradingWorkspaceConfig;
}>;
export declare const workspacePermissions: string[];
export declare function workspaceDocuments(): UiDocument[];
export declare function compileWorkspace(
  documents?: UiDocument[],
): ApplicationPlan;
export declare function createWorkspaceDispatch(options: {
  plan: ApplicationPlan;
  permissions?: string[];
  handlers: Record<
    string,
    (input: string) => { ok: boolean } | Promise<{ ok: boolean }>
  >;
  onResult?: (
    id: string,
    result: { ok: boolean; code?: string; message?: string },
  ) => void;
}): {
  dispose(): void;
  execute(
    id: string,
    input: unknown,
  ): Promise<{ ok: boolean; code?: string; message?: string }>;
};
