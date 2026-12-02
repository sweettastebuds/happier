import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';

import { RPC_METHODS } from '@happier-dev/protocol/rpc';

import { logger } from '@/ui/logger';
import { createEncryptedRpcTestClient } from './encryptedRpc.testkit';
import { registerCapabilitiesHandlers } from './capabilities';

type InvokeResult = Readonly<{
  ok: boolean;
  error?: { code?: string; message?: string };
  result?: { plan?: { installMode?: string; title?: string } };
}>;

async function readLogText(): Promise<string> {
  logger.flushSync();
  try {
    return await readFile(logger.getLogPath(), 'utf8');
  } catch (error) {
    // The appender creates the log file on its first write.
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return '';
    throw error;
  }
}

async function readLogAppendedAfter(markerByte: number): Promise<string> {
  return (await readLogText()).slice(markerByte);
}

async function currentLogByte(): Promise<number> {
  return (await readLogText()).length;
}

describe('capabilities.invoke cli.<agent> install', () => {
  it('offers the Hermes and OMP vendor recipes through the daemon install plan', async () => {
    const { call } = createEncryptedRpcTestClient({
      scopePrefix: 'install-vendor-plan',
      registerHandlers: registerCapabilitiesHandlers,
    });

    for (const agentId of ['hermes', 'omp']) {
      await expect(call<InvokeResult, Record<string, unknown>>(RPC_METHODS.CAPABILITIES_INVOKE, {
        id: `cli.${agentId}`,
        method: 'install',
        params: { dryRun: true },
      })).resolves.toMatchObject({ ok: true, result: { plan: { installMode: 'vendor_recipe' } } });
    }
  });

  it('requires explicit consent before running a vendor installer', async () => {
    const { call } = createEncryptedRpcTestClient({
      scopePrefix: 'install-consent-gate',
      registerHandlers: registerCapabilitiesHandlers,
    });

    await expect(call<InvokeResult, Record<string, unknown>>(RPC_METHODS.CAPABILITIES_INVOKE, {
      id: 'cli.claude',
      method: 'install',
      params: { skipIfInstalled: false },
    })).resolves.toMatchObject({ ok: false, error: { code: 'install-confirmation-required' } });
  });

  it('records a refusal in the daemon log when Happier does not manage the CLI here', async () => {
    const { call } = createEncryptedRpcTestClient({
      scopePrefix: 'install-refusal-log',
      registerHandlers: registerCapabilitiesHandlers,
    });
    const beforeLogByte = await currentLogByte();

    const refusal = await call<InvokeResult, Record<string, unknown>>(RPC_METHODS.CAPABILITIES_INVOKE, {
      id: 'cli.kiro',
      method: 'install',
      params: { dryRun: true },
    });

    expect(refusal).toMatchObject({ ok: false, error: { code: 'install-not-available' } });
    const refusalLine = (await readLogAppendedAfter(beforeLogByte))
      .split('\n')
      .find((line) => line.includes('"install-not-available"'));
    expect(refusalLine, 'expected a daemon log record for the refused install').toBeDefined();
    expect(JSON.parse(refusalLine!.slice(refusalLine!.indexOf('{')))).toMatchObject({
      agentId: 'kiro',
      code: 'install-not-available',
      platform: process.platform,
    });
  });

  it('does not record an install refusal for a consent-gated vendor recipe', async () => {
    const { call } = createEncryptedRpcTestClient({
      scopePrefix: 'install-consent-log-silence',
      registerHandlers: registerCapabilitiesHandlers,
    });
    const beforeLogByte = await currentLogByte();

    await expect(call<InvokeResult, Record<string, unknown>>(RPC_METHODS.CAPABILITIES_INVOKE, {
      id: 'cli.claude',
      method: 'install',
      params: { skipIfInstalled: false },
    })).resolves.toMatchObject({ ok: false, error: { code: 'install-confirmation-required' } });

    expect(await readLogAppendedAfter(beforeLogByte)).not.toContain('"install-not-available"');
  });
});
