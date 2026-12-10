import { TradingWorkspace, createScriptController } from '@vict-trading/workspace-svelte';
import type { TradingWorkspaceConfig } from '@vict-trading/workspace-svelte';
import { createWorkspaceController } from '@vict-trading/workspace-svelte/controllers';
import { chartNode } from '@vict-trading/workspace-svelte/document';

declare const options: TradingWorkspaceConfig;
const chart = createWorkspaceController(options);
void [TradingWorkspace, createScriptController, chart, chartNode];
