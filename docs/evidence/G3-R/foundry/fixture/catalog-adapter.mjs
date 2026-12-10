import { readFileSync } from 'node:fs';
// Runtime capture of this installed renderer's stock descriptors, used as CLI inputs.
export const descriptors = JSON.parse(
  readFileSync(new URL('./stock.json', import.meta.url), 'utf8')
);
