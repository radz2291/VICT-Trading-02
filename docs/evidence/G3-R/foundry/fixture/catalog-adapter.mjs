import { readFileSync } from 'node:fs';
import { resource, contracts, capabilityAction } from './domain.mjs';
// Runtime capture of this installed renderer's stock descriptors, used as CLI inputs.
export const descriptors = JSON.parse(
  readFileSync(new URL('./stock.json', import.meta.url), 'utf8')
);
export const nativeOptions = {
  uiExtensions: descriptors,
  resources: [resource],
  contracts: contracts.map(({ id, revision, presentationFields }) => ({
    id,
    revision,
    presentationFields,
  })),
  capabilities: [
    {
      id: capabilityAction.capabilityId,
      revision: capabilityAction.capabilityRevision,
    },
  ],
};
