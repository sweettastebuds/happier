import { describe, expect, it } from 'vitest';

import { createHermesCliCapability } from './capability';
import type { HermesGatewayServiceStatus } from './gatewayService';

const context = { cliSnapshot: { clis: { hermes: { available: true, resolvedPath: '/bin/hermes' } } } } as never;
const inert = {
  readGatewayService: async () => ({ state: 'unknown', message: 'not requested' } as const),
  installGatewayService: async () => ({ ok: false, code: 'status-unknown', message: 'not requested' } as const),
};
const profiles = [{ name: 'default', active: true }, { name: 'work', active: false }];

describe('cli.hermes capability', () => {
  it('adds the profiles only when asked', async () => {
    const capability = createHermesCliCapability({ ...inert, listProfiles: async () => profiles });
    const plain = await capability.detect({ request: { id: 'cli.hermes' }, context }) as Record<string, unknown>;
    expect(plain.available).toBe(true);
    expect(plain).not.toHaveProperty('profiles');

    const withProfiles = await capability.detect({
      request: { id: 'cli.hermes', params: { includeProfiles: true } },
      context,
    }) as Record<string, unknown>;
    expect(withProfiles.profiles).toEqual(profiles);
  });

  it('surfaces a listing failure on the result and skips listing when Hermes is missing', async () => {
    const failing = createHermesCliCapability({ ...inert, listProfiles: async () => { throw new Error('exit code 1'); } });
    const result = await failing.detect({ request: { id: 'cli.hermes', params: { includeProfiles: true } }, context }) as Record<string, unknown>;
    expect(result.profilesError).toMatch(/exit code 1/);
    expect(result).not.toHaveProperty('profiles');

    let called = false;
    const missing = createHermesCliCapability({ ...inert, listProfiles: async () => { called = true; return profiles; } });
    const absent = await missing.detect({
      request: { id: 'cli.hermes', params: { includeProfiles: true } },
      context: { cliSnapshot: { clis: {} } } as never,
    }) as Record<string, unknown>;
    expect(absent.available).toBe(false);
    expect(called).toBe(false);
  });

  it('reports the gateway service only when asked and keeps a read failure off the result data path', async () => {
    const status: HermesGatewayServiceStatus = { available: true, backend: 'systemd', installed: true, enabled: true, choice: 'install', managed: false, reason: null };
    const reading = { state: 'known', status } as const;
    const capability = createHermesCliCapability({
      listProfiles: async () => profiles,
      readGatewayService: async () => reading,
      installGatewayService: async () => ({ ok: true, outcome: 'installed', status: reading.status }),
    });
    const plain = await capability.detect({ request: { id: 'cli.hermes' }, context }) as Record<string, unknown>;
    expect(plain).not.toHaveProperty('gatewayService');
    const asked = await capability.detect({
      request: { id: 'cli.hermes', params: { includeGatewayService: true } },
      context,
    }) as Record<string, unknown>;
    expect(asked.gatewayService).toEqual(reading);
    expect(asked).not.toHaveProperty('profiles');
  });

  it('installs the gateway service through the explicit invoke method only', async () => {
    const status: HermesGatewayServiceStatus = { available: true, backend: 'systemd', installed: true, enabled: true, choice: 'install', managed: false, reason: null };
    let installs = 0;
    const capability = createHermesCliCapability({
      listProfiles: async () => profiles,
      readGatewayService: async () => ({ state: 'unknown', message: 'x' }),
      installGatewayService: async () => { installs += 1; return { ok: true, outcome: 'installed', status }; },
    });
    expect(capability.descriptor.methods).toHaveProperty('installGatewayService');
    expect(await capability.invoke!({ method: 'installGatewayService' })).toEqual({ ok: true, result: { outcome: 'installed', status } });
    expect(installs).toBe(1);
    await expect(capability.invoke!({ method: 'install' })).rejects.toThrow(/Unsupported method/);
    expect(installs).toBe(1);
  });

  it('returns an install failure as an error response with its code', async () => {
    const capability = createHermesCliCapability({
      listProfiles: async () => profiles,
      readGatewayService: async () => ({ state: 'unknown', message: 'x' }),
      installGatewayService: async () => ({ ok: false, code: 'unavailable', message: 'container' }),
    });
    expect(await capability.invoke!({ method: 'installGatewayService' })).toEqual({
      ok: false, error: { message: 'container', code: 'unavailable' },
    });
  });
});
