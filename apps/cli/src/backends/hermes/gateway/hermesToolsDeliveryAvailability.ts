import { isPosixShellBridgeAvailable } from '@/agent/tools/happierTools/runtime/posixShellBridgeAvailability';
import type {
  AgentToolsDeliveryAvailabilityResolver,
  AgentToolsDeliveryRuntimeContext,
} from '@/agent/tools/happierTools/runtime/resolveAgentToolsDelivery';
import { requireProviderCliLaunchSpec } from '@/runtime/managedTools/requireProviderCliLaunchSpec';
import { logger } from '@/ui/logger';

import type { HermesCommandRunner } from './attach';
import { resolveHermesProfileBinding } from './hermesProfile';
import { runHermesCommand } from './runHermesCommand';

type Boundary = Readonly<{
  runCommand?: HermesCommandRunner;
  resolveLaunch?: (processEnv: NodeJS.ProcessEnv) => Readonly<{ command: string; args: readonly string[] }>;
}>;

/**
 * Hermes runs the bridge command in the gateway's terminal backend. Only a local backend runs it on
 * this machine, so any other backend (docker, ssh, modal, ...) means the agent cannot use the bridge.
 *
 * `hermes [-p profile] config get terminal.backend` (hermes_cli/config.py `get_config_value`) is a
 * read-only print of the profile's resolved config value: the default `local` when unset, exit 1 for an
 * unknown key. Known limit: a `TERMINAL_ENV` in the gateway's environment or `.env` governs the real
 * backend whenever config.yaml does not set `terminal.backend` explicitly (env_loader.py,
 * terminal_env.py), and this value does not show that.
 *
 * A backend that cannot be read (old Hermes, failure, timeout, unexpected output) is treated as
 * non-local: the prompt must never ask for tools the agent may not have. It is logged once, without
 * any config content.
 */
export function createHermesToolsDeliveryAvailabilityResolver(
  boundary: Boundary = {},
): AgentToolsDeliveryAvailabilityResolver {
  return async (context: AgentToolsDeliveryRuntimeContext): Promise<boolean> => {
    if (!isPosixShellBridgeAvailable(context)) return false;
    const processEnv = { ...process.env, ...context.environmentVariables } as NodeJS.ProcessEnv;
    const unreadable = (reason: string): false => {
      logger.infoFile('[hermes] terminal backend unreadable; Happier tools withheld for this session', { reason });
      return false;
    };
    try {
      const profile = resolveHermesProfileBinding({
        metadata: context.metadata as Parameters<typeof resolveHermesProfileBinding>[0]['metadata'],
        env: processEnv,
      });
      const launch = boundary.resolveLaunch?.(processEnv) ?? requireProviderCliLaunchSpec('hermes', { processEnv });
      const result = await (boundary.runCommand ?? runHermesCommand)({
        command: launch.command,
        args: [...launch.args, ...(profile.name ? ['-p', profile.name] : []), 'config', 'get', 'terminal.backend'],
        env: processEnv,
      });
      if (result.exitCode !== 0) return unreadable(`exit ${result.exitCode}`);
      const lines = result.stdout.trim().split(/\r?\n/);
      if (lines.length !== 1 || !lines[0]) return unreadable('unexpected output');
      if (lines[0].trim().toLowerCase() === 'local') return true;
      logger.infoFile('[hermes] non-local terminal backend; Happier tools withheld for this session');
      return false;
    } catch (error) {
      return unreadable(error instanceof Error ? error.name : 'error');
    }
  };
}
