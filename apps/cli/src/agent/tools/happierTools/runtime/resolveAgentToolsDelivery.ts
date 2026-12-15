import { getAgentToolsCapability, resolveAgentIdFromFlavor, type AgentId } from '@happier-dev/agents';

export type AgentToolsDeliveryRuntimeContext = Readonly<{
  platform?: NodeJS.Platform;
  environmentVariables?: Readonly<Record<string, string | undefined>>;
  directory?: string | null;
  /** Session metadata snapshot, for availability checks scoped to the session (e.g. its Hermes profile). */
  metadata?: unknown;
}>;

export type AgentToolsDeliveryAvailabilityResolver = (
  context: AgentToolsDeliveryRuntimeContext,
) => boolean | Promise<boolean>;

export function resolveAgentToolsDelivery(
  agentId: AgentId | string,
  runtimeContext: AgentToolsDeliveryRuntimeContext = {},
  resolveRuntimeAvailability?: (context: AgentToolsDeliveryRuntimeContext) => boolean,
): 'native_mcp' | 'shell_bridge' | 'unsupported' {
  try {
    const resolvedAgentId = resolveAgentIdFromFlavor(agentId);
    if (!resolvedAgentId) return 'unsupported';
    const delivery = getAgentToolsCapability(resolvedAgentId).delivery;
    return delivery === 'shell_bridge'
      && resolveRuntimeAvailability
      && !resolveRuntimeAvailability(runtimeContext)
        ? 'unsupported'
        : delivery;
  } catch {
    return 'unsupported';
  }
}

/** The runner's entry point: awaits a (possibly process-backed) availability check, then decides once. */
export async function resolveAgentToolsDeliveryAsync(
  agentId: AgentId | string,
  runtimeContext: AgentToolsDeliveryRuntimeContext,
  resolveRuntimeAvailability?: AgentToolsDeliveryAvailabilityResolver,
): Promise<'native_mcp' | 'shell_bridge' | 'unsupported'> {
  const available = resolveRuntimeAvailability ? await resolveRuntimeAvailability(runtimeContext) : undefined;
  return resolveAgentToolsDelivery(
    agentId,
    runtimeContext,
    available === undefined ? undefined : () => available,
  );
}
