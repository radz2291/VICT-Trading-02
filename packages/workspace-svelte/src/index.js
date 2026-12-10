import ChartSurface from './ChartSurface.svelte';
export { default as TradingWorkspace } from './TradingWorkspace.svelte';
export {
  createWorkspaceController,
  createScriptController,
  createSimulationController,
} from './controllers.js';
export {
  workspaceDocuments,
  compileWorkspace,
  workspacePermissions,
} from './fragments.js';
export { createWorkspaceDispatch } from './commands.js';
import { chartDescriptor } from './document.js';
export { chartDescriptor, chartNode, drawingButton } from './document.js';
export {
  createChartView,
  applyDrawingIntent,
  sameChartContext,
} from './view.js';
export { default as ChartScope } from './ChartScope.svelte';
export const chartImplementation = {
  extensionId: chartDescriptor.id,
  revision: chartDescriptor.revision,
  rendererImplementationId: chartDescriptor.rendererImplementationId,
  abi: chartDescriptor.abi,
  slots: [],
  styleTargets: chartDescriptor.styleTargets,
  component: ChartSurface,
};
