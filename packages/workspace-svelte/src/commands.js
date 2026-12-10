import { defineContract } from '@victframework/contracts';
import { resources, workspacePermissions } from './fragments.js';

const refusal = (code, message) => ({ ok: false, code, message });
export const commandInput = defineContract({
  id: 'workspace.command.input',
  revision: '1',
  presentationFields: { value: 'string' },
  parse(input) {
    if (
      input &&
      typeof input === 'object' &&
      !Array.isArray(input) &&
      Object.keys(input).length === 1 &&
      Object.hasOwn(input, 'value') &&
      typeof input.value === 'string'
    ) {
      return { ok: true, value: { value: input.value } };
    }
    return {
      ok: false,
      issues: [
        {
          code: 'invalid_input',
          path: 'value',
          message: 'A workspace command requires a text value.',
        },
      ],
    };
  },
});

/** Public ApplicationDataAdapter. The resource operation is the single entry to each local domain effect. */
function workspaceData(handlers, grants) {
  const catalog = new Map(resources.map((resource) => [resource.id, resource]));
  let closed = false;
  return {
    id: 'trading.workspace.local',
    revision: '1',
    dispose() {
      closed = true;
    },
    async query() {
      return refusal(
        'DATA_UNSUPPORTED_QUERY',
        'Use the workspace subscription to read its current state.',
      );
    },
    async mutate(request, context) {
      if (closed)
        return refusal('WORKSPACE_CLOSED', 'This workspace has closed.');
      const resource = catalog.get(request.resourceId);
      const operation = resource?.mutations.find(
        (entry) => entry.op === request.op,
      );
      if (!operation || !Object.hasOwn(handlers, resource.id))
        return refusal(
          'DATA_MUTATION_NOT_DECLARED',
          'Unknown workspace operation.',
        );
      if (
        context.effect !== operation.effect ||
        !operation.permissions.every(
          (p) => grants.has(p) && context.permissions.includes(p),
        )
      )
        return refusal(
          'DATA_UNAUTHORIZED',
          'This workspace lacks permission for ' + operation.op + '.',
        );
      if (operation.inputContractId !== commandInput.id)
        return refusal(
          'CONTRACT_REJECTED',
          'The command input contract is unavailable.',
        );
      const parsed = commandInput.parse(request.input);
      if (!parsed.ok)
        return refusal('CONTRACT_REJECTED', parsed.issues[0].message);
      const outcome = await handlers[resource.id](parsed.value.value);
      if (!outcome || typeof outcome.ok !== 'boolean')
        return refusal(
          'INVALID_OUTCOME',
          'The operation did not confirm its result.',
        );
      if (!outcome.ok)
        return refusal(
          outcome.code || 'ACTION_REFUSED',
          outcome.message || outcome.code || 'Workspace action refused.',
        );
      return { ok: true, row: { operation: operation.op, outcome } };
    },
  };
}

/** Native compiled ActionDispatcher port. Grants belong to the injected local host, never to a UI event. */
export function createWorkspaceDispatch({
  plan,
  handlers,
  permissions = workspacePermissions,
  onResult = () => {},
}) {
  const grants = new Set(permissions);
  const data = workspaceData(handlers, grants);
  let closed = false;
  return {
    dispose() {
      closed = true;
      data.dispose();
    },
    async execute(id, input) {
      let result;
      try {
        const command = Object.hasOwn(plan.actions, id) && plan.actions[id];
        if (
          !command ||
          command.kind !== 'mutation' ||
          command.resourceRevision !== '1' ||
          command.inputContractId !== commandInput.id ||
          command.inputContractRevision !== commandInput.revision
        )
          result = refusal('ACTION_UNDECLARED', 'Unknown workspace action.');
        else {
          const response = await data.mutate(
            { resourceId: command.resourceId, op: command.op, input },
            { effect: 'write', permissions: [...grants] },
          );
          result = response.ok ? response.row.outcome : response;
        }
      } catch (error) {
        result = refusal(
          'ACTION_FAILED',
          error instanceof Error ? error.message : 'Workspace action failed.',
        );
      }
      if (!closed) onResult(id, result);
      return result;
    },
  };
}
