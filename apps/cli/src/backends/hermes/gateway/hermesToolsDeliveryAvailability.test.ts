import { describe, expect, it } from 'vitest';

import { resolveAgentToolsDeliveryAsync } from '@/agent/tools/happierTools/runtime/resolveAgentToolsDelivery';
import type { HermesCommandInvocation, HermesCommandResult } from './attach';
import { createHermesToolsDeliveryAvailabilityResolver } from './hermesToolsDeliveryAvailability';

function resolverWith(run: (invocation: HermesCommandInvocation) => Promise<HermesCommandResult>) {
  const calls: HermesCommandInvocation[] = [];
  const resolver = createHermesToolsDeliveryAvailabilityResolver({
    runCommand: async (invocation) => { calls.push(invocation); return await run(invocation); },
    resolveLaunch: () => ({ command: 'hermes', args: [] }),
  });
  return { resolver, calls };
}

const ok = (stdout: string): HermesCommandResult => ({ exitCode: 0, stdout, stderr: '' });
const deliveryFor = (resolver: ReturnType<typeof resolverWith>['resolver'], extra: Record<string, unknown> = {}) =>
  resolveAgentToolsDeliveryAsync('hermes', { platform: 'linux', environmentVariables: {}, ...extra }, resolver);

describe('Hermes tools delivery availability (terminal backend)', () => {
  it('keeps the shell bridge for a local terminal backend and reads it read-only for the selected profile', async () => {
    const { resolver, calls } = resolverWith(async () => ok('local\n'));
    await expect(deliveryFor(resolver, { environmentVariables: { HAPPIER_HERMES_PROFILE: 'work' } })).resolves.toBe('shell_bridge');
    expect(calls[0]?.args).toEqual(['-p', 'work', 'config', 'get', 'terminal.backend']);
  });

  it('uses the active profile when none is requested', async () => {
    const { resolver, calls } = resolverWith(async () => ok('local\n'));
    await deliveryFor(resolver);
    expect(calls[0]?.args).toEqual(['config', 'get', 'terminal.backend']);
  });

  it('prefers the profile recorded in session metadata', async () => {
    const { resolver, calls } = resolverWith(async () => ok('local\n'));
    await deliveryFor(resolver, { metadata: { hermesProfileId: '/h/p/rec', hermesProfileName: 'recorded' } });
    expect(calls[0]?.args.slice(0, 2)).toEqual(['-p', 'recorded']);
  });

  it.each(['docker', 'ssh', 'modal'])('resolves unsupported when the terminal backend is %s', async (backend) => {
    const { resolver } = resolverWith(async () => ok(`${backend}\n`));
    await expect(deliveryFor(resolver)).resolves.toBe('unsupported');
  });

  it.each([
    ['old Hermes / unset key', async () => ({ exitCode: 1, stdout: '', stderr: 'Config key not set' })],
    ['timeout or spawn failure', async () => { throw new Error('the Hermes CLI timed out'); }],
    ['unexpected output', async () => ok('line one\nline two\n')],
  ] as const)('fails closed to unsupported when the backend cannot be read (%s)', async (_label, run) => {
    const { resolver } = resolverWith(run);
    await expect(deliveryFor(resolver)).resolves.toBe('unsupported');
  });

  it('does not spawn Hermes on Windows, where the bridge is already unavailable', async () => {
    const { resolver, calls } = resolverWith(async () => ok('local\n'));
    await expect(deliveryFor(resolver, { platform: 'win32' })).resolves.toBe('unsupported');
    expect(calls).toHaveLength(0);
  });
});
