/**
 * Pre-session model discovery for Hermes: attach to the profile's gateway (Hermes starts it when none is
 * running, within the probe budget) and read `model.options`
 * (which needs no session). The generic ACP fallback cannot serve Hermes: it would create a real
 * gateway session per probe and the gateway backend exposes no ACP model state to read.
 *
 * Contract source: Hermes `gateway/session_config.py::model_options` / `tui_gateway/contracts`.
 */
import type {
  PreflightSessionControlsProbeAdapter,
  PreflightSessionControlsProbeParams,
} from '@/capabilities/probes/preflightSessionControlsProbeAdapterTypes';
import { requireProviderCliLaunchSpec } from '@/runtime/managedTools/requireProviderCliLaunchSpec';
import { logger } from '@/ui/logger';

import { attachHermesGateway, type HermesCommandRunner } from '../gateway/attach';
import { connectHermesGatewayClient } from '../gateway/HermesGatewayClient';
import { resolveHermesProfileBinding } from '../gateway/hermesProfile';
import { readHermesModelCatalog } from '../gateway/modelCatalog';
import { runHermesCommand } from '../gateway/runHermesCommand';

type HermesPreflightBoundary = Readonly<{
  /** Child-process boundary (`hermes gateway attach --json`). */
  runCommand?: HermesCommandRunner;
  resolveLaunch?: (processEnv: NodeJS.ProcessEnv) => Readonly<{ command: string; args: readonly string[] }>;
}>;

export function createHermesPreflightModelsProbeAdapter(boundary: HermesPreflightBoundary = {}): PreflightSessionControlsProbeAdapter {
  const probeModelsRaw = async (params: PreflightSessionControlsProbeParams): Promise<unknown | null> => {
    const processEnv = params.processEnv ?? process.env;
    const startedAt = Date.now();
    const deadlineAt = params.deadlineAt ?? startedAt + params.timeoutMs;
    try {
      const launch = boundary.resolveLaunch?.(processEnv) ?? requireProviderCliLaunchSpec('hermes', { processEnv });
      const profile = resolveHermesProfileBinding({ metadata: null, env: processEnv });
      const client = await connectHermesGatewayClient({
        attach: () => attachHermesGateway({
          flow: 'picker',
          launch,
          profile: profile.name,
          env: processEnv,
          run: boundary.runCommand ?? runHermesCommand,
          signal: params.signal,
          budgetMs: deadlineAt - Date.now(),
        }),
        requestTimeoutMs: params.timeoutMs,
        signal: params.signal,
      });
      params.onNativeCleanup?.(() => client.close());
      try {
        const result = await client.request('model.options', {}, { timeoutMs: Math.max(1, deadlineAt - Date.now()), signal: params.signal });
        const { models } = readHermesModelCatalog(result);
        logger.infoFile('[hermes] model discovery succeeded', { flow: 'picker', modelCount: models.length, durationMs: Date.now() - startedAt });
        return models;
      } finally {
        await client.close().catch(() => undefined);
      }
    } catch (error) {
      if (params.signal?.aborted) throw error;
      // The generic probe maps null to a static fallback + refresh error; this is the only trace of why.
      logger.warnFile('[hermes] model discovery failed', error);
      return null;
    }
  };
  return { probeModelsRaw };
}

export const hermesPreflightModelsProbeAdapter = createHermesPreflightModelsProbeAdapter();
