import { isSafeFirstPartyHappierActionToolCall } from '@/agent/tools/happierTools/resolveHappierActionForMcpToolName';
import { parseTrustedHappierToolsShellBridgeCommand } from '@/agent/tools/happierTools/runtime/buildHappierToolsShellBridgeCommand';

import { extractShellCommand } from './permissionToolIdentifier';

const AUTO_APPROVE_HAPPIER_SHELL_BRIDGE_TOOLS = new Set(['change_title', 'session_title_set', 'save_memory', 'think']);

/**
 * True only for a shell tool call whose command is exactly the bridge command this CLI generates
 * (`parseTrusted...` rejects chained, truncated, redacted or foreign-launcher commands) and whose
 * operation is a discovery listing or a first-party Happier tool already allowlisted for tool calls
 * from every other agent. Shared by every permission handler that sees shell-bridge commands.
 */
export function isTrustedHappierToolsShellBridgeToolCall(toolName: string, input: unknown): boolean {
  const lowerToolName = toolName.toLowerCase();
  if (lowerToolName !== 'bash' && lowerToolName !== 'execute' && lowerToolName !== 'shell') {
    return false;
  }

  const command = extractShellCommand(input);
  if (!command) return false;

  const parsed = parseTrustedHappierToolsShellBridgeCommand(command);
  if (!parsed) return false;
  if (parsed.kind === 'list') return true;
  if (parsed.source !== 'happier') return false;
  if (AUTO_APPROVE_HAPPIER_SHELL_BRIDGE_TOOLS.has(parsed.tool)) return true;
  if (parsed.argsJson == null) return false;
  try {
    return isSafeFirstPartyHappierActionToolCall({
      toolName: parsed.tool,
      input: JSON.parse(parsed.argsJson),
    });
  } catch {
    return false;
  }
}
