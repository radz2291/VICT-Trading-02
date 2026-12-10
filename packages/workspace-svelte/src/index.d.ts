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
  encoded: unknown
): MutationResult | Promise<MutationResult>;
export declare function sameChartContext(
  a: ChartContext | undefined,
  b: ChartContext | undefined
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
  drawingIntent?: UiOutputBinding
): UiNode;
export declare function drawingButton(
  id: string,
  label: string,
  actionId: string,
  input?: Record<string, UiExpression>,
  disabled?: UiExpression
): UiNode;
