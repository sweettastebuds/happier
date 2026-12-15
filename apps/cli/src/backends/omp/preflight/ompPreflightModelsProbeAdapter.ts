/**
 * Pre-session model discovery for omp: a one-shot `omp --mode rpc --no-session` child answers
 * `get_available_models` and is disposed. The generic fallback would start a full session per probe.
 *
 * Contract source: oh-my-pi `--no-session` keeps the session in memory (main.ts, `SessionManager.inMemory`)
 * and `get_available_models` only awaits the model registry refresh (rpc-mode.ts), so no session is needed.
 * The transport (`ready` handshake, protocol v2 chunking) is owned by `PiRpcBackend`.
 */
import type {
  PreflightSessionControlsProbeAdapter,
  PreflightSessionControlsProbeParams,
} from '@/capabilities/probes/preflightSessionControlsProbeAdapterTypes';
import { PiRpcBackend } from '@/backends/pi/rpc/PiRpcBackend';
import { requireProviderCliLaunchSpec } from '@/runtime/managedTools/requireProviderCliLaunchSpec';
import { logger } from '@/ui/logger';

async function probeOmpModels(params: PreflightSessionControlsProbeParams): Promise<unknown | null> {
  const processEnv = params.processEnv ?? process.env;
  let backend: PiRpcBackend | null = null;
  try {
    const launch = requireProviderCliLaunchSpec('omp', { processEnv });
    backend = new PiRpcBackend({
      flavor: 'omp',
      cwd: params.cwd,
      command: launch.command,
      args: [...launch.args, '--mode', 'rpc', '--no-session'],
      env: Object.fromEntries(Object.entries({ ...processEnv, CI: '1' })
        .filter((entry): entry is [string, string] => typeof entry[1] === 'string')),
    });
    const ownedBackend = backend;
    params.onNativeCleanup?.(() => ownedBackend.dispose());
    return await ownedBackend.discoverModels({ timeoutMs: params.timeoutMs, deadlineAt: params.deadlineAt, signal: params.signal });
  } catch (error) {
    if (params.signal?.aborted) throw error;
    // The generic probe maps null to a static fallback + refresh error; this is the only trace of why.
    logger.warnFile('[omp] model discovery failed', error);
    return null;
  } finally {
    await backend?.dispose();
  }
}

export const ompPreflightModelsProbeAdapter: PreflightSessionControlsProbeAdapter = {
  connectedServiceAuth: 'materialized-env',
  failureCacheStrategy: 'cooldown',
  probeModelsRaw: probeOmpModels,
};
