import { resolveHappierRuntimeContextEnvFromConfiguration } from '@/utils/env/resolveHappierRuntimeContextEnvFromConfiguration';
import { configuration, type ShellBridgeContextEnvMode } from '@/configuration';

export const HAPPIER_SHELL_BRIDGE_CONTEXT_ENV_KEY = 'HAPPIER_SHELL_BRIDGE_CONTEXT_ENV';

/**
 * Non-secret Happier context to inline in a bridge command. The global setting chooses the mode;
 * a delivery whose shell cannot inherit the runner's environment (`required: 'full'`) always gets
 * the full context, so the command reaches the right home, server and scope without any user setting.
 */
export function resolveHappierToolsShellBridgeContextEnv(
  required?: Exclude<ShellBridgeContextEnvMode, 'off' | 'home'>,
): Record<string, string> {
  const mode: ShellBridgeContextEnvMode = required ?? configuration.shellBridgeContextEnvMode;
  if (mode === 'off') return {};

  const contextEnv = resolveHappierRuntimeContextEnvFromConfiguration();
  if (mode === 'full') return contextEnv;

  const homeDir = contextEnv.HAPPIER_HOME_DIR;
  return typeof homeDir === 'string' && homeDir.trim().length > 0
    ? { HAPPIER_HOME_DIR: homeDir }
    : {};
}
