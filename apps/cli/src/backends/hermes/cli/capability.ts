import { CapabilityError } from '@/capabilities/errors';
import type { Capability } from '@/capabilities/service';
import { buildCliCapabilityData } from '@/capabilities/probes/cliBase';
import { resolveProviderCliLaunchSpec } from '@/runtime/managedTools/requireProviderCliLaunchSpec';

import { runHermesCommand } from '../gateway/runHermesCommand';
import {
  installHermesGatewayService,
  readHermesGatewayService,
  type HermesGatewayServiceInstallResult,
  type HermesGatewayServiceReading,
} from './gatewayService';
import { listHermesProfiles, type HermesProfileListEntry } from './profileList';

async function listProfilesFromInstalledHermes(): Promise<HermesProfileListEntry[]> {
  const launch = resolveProviderCliLaunchSpec('hermes');
  if (!launch) throw new Error('The Hermes CLI could not be resolved.');
  return await listHermesProfiles({ launch, env: process.env, run: runHermesCommand });
}

function resolveLaunchOrThrow() {
  const launch = resolveProviderCliLaunchSpec('hermes');
  if (!launch) throw new Error('The Hermes CLI could not be resolved.');
  return launch;
}

async function readGatewayServiceFromInstalledHermes(): Promise<HermesGatewayServiceReading> {
  try {
    return await readHermesGatewayService({ launch: resolveLaunchOrThrow(), env: process.env, run: runHermesCommand });
  } catch (error) {
    return { state: 'unknown', message: error instanceof Error ? error.message : String(error) };
  }
}

async function installGatewayServiceWithInstalledHermes(signal?: AbortSignal): Promise<HermesGatewayServiceInstallResult> {
  try {
    return await installHermesGatewayService({ launch: resolveLaunchOrThrow(), env: process.env, run: runHermesCommand, signal });
  } catch (error) {
    return { ok: false, code: 'status-unknown', message: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * `cli.hermes`. With `includeProfiles` it also reports the machine's Hermes profiles, the choices for
 * the new-session profile selector (a session's profile is fixed when it starts). With
 * `includeGatewayService` it reports Hermes's own gateway service; `installGatewayService` installs it
 * on an explicit request only.
 */
export function createHermesCliCapability(deps: Readonly<{
  listProfiles: () => Promise<readonly HermesProfileListEntry[]>;
  readGatewayService: () => Promise<HermesGatewayServiceReading>;
  installGatewayService: (signal?: AbortSignal) => Promise<HermesGatewayServiceInstallResult>;
}>): Capability {
  return {
    descriptor: {
      id: 'cli.hermes',
      kind: 'cli',
      title: 'Hermes CLI',
      methods: { installGatewayService: { title: 'Install the Hermes gateway service' } },
    },
    detect: async ({ request, context }) => {
      const data = buildCliCapabilityData({ request, entry: context.cliSnapshot?.clis?.hermes });
      if (!data.available) return data;
      const params = request.params ?? {};
      const gatewayService = params.includeGatewayService === true ? await deps.readGatewayService() : null;
      const withService = gatewayService ? { ...data, gatewayService } : data;
      if (params.includeProfiles !== true) return withService;
      try {
        return { ...withService, profiles: await deps.listProfiles() };
      } catch (error) {
        return { ...withService, profilesError: error instanceof Error ? error.message : String(error) };
      }
    },
    invoke: async ({ method, signal }) => {
      if (method !== 'installGatewayService') throw new CapabilityError(`Unsupported method: ${method}`, 'unsupported-method');
      const result = await deps.installGatewayService(signal);
      if (!result.ok) return { ok: false, error: { message: result.message, code: result.code } };
      return { ok: true, result: { outcome: result.outcome, status: result.status } };
    },
  };
}

export const cliCapability: Capability = createHermesCliCapability({
  listProfiles: listProfilesFromInstalledHermes,
  readGatewayService: readGatewayServiceFromInstalledHermes,
  installGatewayService: installGatewayServiceWithInstalledHermes,
});
