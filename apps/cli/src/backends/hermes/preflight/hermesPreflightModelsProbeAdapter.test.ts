import { afterEach, describe, expect, it } from 'vitest';

import { createFakeAttachRunner, startFakeHermesGateway, type FakeHermesGateway } from '../gateway/fakeHermesGateway.testkit';
import { createHermesPreflightModelsProbeAdapter } from './hermesPreflightModelsProbeAdapter';

// Row shape: Hermes tui_gateway/contracts/config_free_tier_control.py::ModelOptionProvider. A user-defined
// OpenAI-compatible endpoint (llama-swap) is a `custom:*` row whose `models` come from its /v1/models.
const CUSTOM_ROW = { slug: 'custom:llama-swap', name: 'llama-swap', models: ['qwen4-35b-a3b', 'qwen3-8b'], is_user_defined: true, is_current: true, authenticated: true };

describe('hermesPreflightModelsProbeAdapter', () => {
  const gateways: FakeHermesGateway[] = [];
  afterEach(async () => { await Promise.all(gateways.splice(0).map((g) => g.close())); });

  async function setup(modelOptions: () => unknown, attach: Parameters<typeof createFakeAttachRunner>[1] = {}) {
    const gateway = await startFakeHermesGateway({ methods: { 'model.options': modelOptions } });
    gateways.push(gateway);
    const runner = createFakeAttachRunner(gateway, attach);
    const adapter = createHermesPreflightModelsProbeAdapter({
      runCommand: runner.run,
      resolveLaunch: () => ({ command: 'hermes', args: [] }),
    });
    const probe = () => adapter.probeModelsRaw!({ cwd: '/work', timeoutMs: 2000, processEnv: {} });
    return { gateway, probe };
  }

  it('lists a custom OpenAI-compatible provider read-only, without creating a Hermes session', async () => {
    const { gateway, probe } = await setup(() => ({
      providers: [CUSTOM_ROW, { slug: 'nokey', name: 'No key', models: ['m'], authenticated: false }],
      model: 'qwen4-35b-a3b',
      provider: 'custom:llama-swap',
    }));

    await expect(probe()).resolves.toEqual([
      { id: 'custom:llama-swap:qwen4-35b-a3b', name: 'qwen4-35b-a3b', description: 'llama-swap' },
      { id: 'custom:llama-swap:qwen3-8b', name: 'qwen3-8b', description: 'llama-swap' },
    ]);
    const methods = gateway.requests.map((r) => r.method);
    expect(methods).toContain('model.options');
    expect(methods).not.toContain('session.create');
    expect(gateway.requests.at(-1)!.params).not.toHaveProperty('session_id');
  });

  it('reports failure (null) when no gateway is running or the result is not a model inventory', async () => {
    const down = await setup(() => ({ providers: [] }), { failWith: { exitCode: 5 } });
    await expect(down.probe()).resolves.toBeNull();
    const garbled = await setup(() => ({ nope: true }));
    await expect(garbled.probe()).resolves.toBeNull();
  });
});
