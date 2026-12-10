import { mount } from 'svelte';
import { TradingWorkspace } from '@vict-trading/workspace-svelte';
import { instruments } from './fixtures.js';

const storage = {
  getItem: (key) => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
  removeItem: (key) => localStorage.removeItem(key),
};
mount(TradingWorkspace, {
  target: document.getElementById('app'),
  props: {
    config: {
      title: 'Trading workspace',
      sourceLabel: 'Generated data',
      namespace: 'vict.trading.workspace.v1',
      instruments,
      storage,
      initialSymbol: 'XAUUSD',
      initialTimeframe: '15m',
    },
  },
});
