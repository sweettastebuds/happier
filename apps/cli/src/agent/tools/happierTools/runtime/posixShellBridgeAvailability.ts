import type { AgentToolsDeliveryRuntimeContext } from './resolveAgentToolsDelivery';

/**
 * The bridge command is a POSIX shell command (env prelude plus single-quoted arguments). Agents whose
 * shell is not known to be POSIX on Windows resolve to `unsupported` there instead of receiving a
 * command their shell would misparse.
 */
export const isPosixShellBridgeAvailable = (context: AgentToolsDeliveryRuntimeContext): boolean =>
  (context.platform ?? process.platform) !== 'win32';
