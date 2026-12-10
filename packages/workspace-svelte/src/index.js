import ChartSurface from './ChartSurface.svelte';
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
