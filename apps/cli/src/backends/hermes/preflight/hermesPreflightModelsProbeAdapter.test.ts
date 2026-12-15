import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { logger } from '@/ui/logger';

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
    const probe = (timeoutMs = 2000) => adapter.probeModelsRaw!({ cwd: '/work', timeoutMs, processEnv: {} });
    return { gateway, probe, runner };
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

  it('logs the model count and the picker flow once discovery succeeds', async () => {
    const infoFile = vi.spyOn(logger, 'infoFile').mockImplementation(() => undefined);
    try {
      const { probe } = await setup(() => ({ providers: [CUSTOM_ROW], model: 'qwen4-35b-a3b', provider: 'custom:llama-swap' }));
      await probe();

      const discovered = infoFile.mock.calls.filter(([message]) => /model discovery/i.test(String(message)));
      expect(discovered).toHaveLength(1);
      expect(discovered[0]![1]).toEqual({ flow: 'picker', modelCount: 2, durationMs: expect.any(Number) });
      expect(infoFile.mock.calls.filter(([, fields]) => (fields as { flow?: string }).flow === 'picker')).toHaveLength(2);
    } finally {
      infoFile.mockRestore();
    }
  });

  it('reports failure (null) when no gateway is running or the result is not a model inventory', async () => {
    const down = await setup(() => ({ providers: [] }), { failWith: { exitCode: 5 } });
    await expect(down.probe()).resolves.toBeNull();
    const garbled = await setup(() => ({ nope: true }));
    await expect(garbled.probe()).resolves.toBeNull();
  });

  it('asks Hermes to start a missing gateway with a start deadline and kill budget inside the probe budget', async () => {
    const { probe, runner } = await setup(() => ({ providers: [] }));
    await probe(30_000);
    const call = runner.calls[0]!;
    expect(call.args).toEqual(expect.arrayContaining(['--start', '--timeout']));
    const startSeconds = Number(call.args[call.args.indexOf('--timeout') + 1]);
    expect(startSeconds).toBeGreaterThan(0);
    expect(call.timeoutMs!).toBeLessThanOrEqual(30_000);
    expect(startSeconds * 1000).toBeLessThan(call.timeoutMs!);
  });

  // Regression, not RED evidence: the mapper was never broken, so this passes without any fix.
  // Fixture provenance (gateway/__fixtures__/model-options.hermes-1.0.0.json): the JSON-RPC reply to
  // `model.options` captured from a live local Hermes v1.0.0 (2e0157dd9307) gateway with 12 providers.
  // Redacted: the user-defined provider's `api_url` host, and the `usage.accounts[0]` credential fingerprint
  // id and label of the gemini row. The user-defined row (and the current `model`) is reduced to four generic
  // model names, so the fixture has 314 models. Field names, types and the other rows are as captured.
  it('lists every model of a real Hermes v1.0.0 model.options reply, including the user-defined provider', async () => {
    const reply = JSON.parse(readFileSync(new URL('../gateway/__fixtures__/model-options.hermes-1.0.0.json', import.meta.url), 'utf8')) as {
      result: { providers: Array<{ slug: string; models: string[]; is_user_defined: boolean }> };
    };
    const { probe } = await setup(() => reply.result);
    const models = (await probe()) as Array<{ id: string; description: string }>;

    const rowModels = reply.result.providers.reduce((n, p) => n + p.models.length, 0);
    expect(reply.result.providers).toHaveLength(12);
    expect(rowModels).toBe(314);
    expect(models).toHaveLength(314);
    expect(new Set(models.map((m) => m.id)).size).toBe(314);
    const forge = reply.result.providers.find((p) => p.slug === 'forge')!;
    expect(forge.is_user_defined).toBe(true);
    expect(models.filter((m) => m.description === 'forge').map((m) => m.id)).toEqual(forge.models.map((m) => `forge:${m}`));
  });
});
