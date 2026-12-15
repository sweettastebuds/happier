import { describe, expect, it } from 'vitest';

import type { HermesCommandInvocation, HermesCommandResult } from '../gateway/attach';
import { HermesCommandTimeoutError } from '../gateway/runHermesCommand';
import {
  HERMES_GATEWAY_INSTALL_TIMEOUT_MS,
  installHermesGatewayService,
  readHermesGatewayService,
} from './gatewayService';

// Payloads recorded from `hermes gateway service-status --json` (Hermes v1.0.4).
const HOST_INSTALLED = '{"available":true,"backend":"systemd","choice":"install","enabled":true,"installed":true,"managed":false,"reason":null}';
const HOST_NOT_INSTALLED = '{"available":true,"backend":"systemd","choice":null,"enabled":false,"installed":false,"managed":false,"reason":null}';
const HOST_DECLINED = '{"available":true,"backend":"systemd","choice":"decline","enabled":false,"installed":false,"managed":false,"reason":null}';
const CONTAINER = '{"available":false,"backend":null,"choice":null,"enabled":false,"installed":false,"managed":false,"reason":"container"}';
const PROBE_ERROR = '{"available":false,"backend":null,"choice":null,"enabled":false,"installed":false,"managed":false,"reason":"error"}';

const launch = { command: 'hermes', args: ['--base'] } as const;

function scripted(steps: ReadonlyArray<HermesCommandResult | Error>) {
  const calls: HermesCommandInvocation[] = [];
  const run = async (invocation: HermesCommandInvocation): Promise<HermesCommandResult> => {
    calls.push(invocation);
    const step = steps[calls.length - 1];
    if (!step) throw new Error('unexpected extra hermes call');
    if (step instanceof Error) throw step;
    return step;
  };
  return { calls, run };
}
const ok = (stdout: string, exitCode = 0): HermesCommandResult => ({ exitCode, stdout, stderr: '' });
const args = (call: HermesCommandInvocation) => call.args.slice(1).join(' ');

describe('readHermesGatewayService', () => {
  it('parses the installed host and the container payloads', async () => {
    const host = scripted([ok(HOST_INSTALLED)]);
    expect(await readHermesGatewayService({ launch, env: {}, run: host.run })).toEqual({
      state: 'known',
      status: { available: true, backend: 'systemd', installed: true, enabled: true, choice: 'install', managed: false, reason: null },
    });
    expect(args(host.calls[0]!)).toBe('gateway service-status --json');

    const container = await readHermesGatewayService({ launch, env: {}, run: scripted([ok(CONTAINER)]).run });
    expect(container).toMatchObject({ state: 'known', status: { available: false, installed: false, reason: 'container' } });
  });

  it('treats a failed probe, old Hermes, bad output and a timeout as unknown, never as not installed', async () => {
    const runs: Array<HermesCommandResult | Error> = [
      ok(PROBE_ERROR, 1),
      { exitCode: 2, stdout: '', stderr: "hermes gateway: error: argument gateway_command: invalid choice: 'service-status'" },
      ok('not json'),
      ok('{"installed":"yes"}'),
      new HermesCommandTimeoutError(8000, '', ''),
    ];
    for (const step of runs) {
      const reading = await readHermesGatewayService({ launch, env: {}, run: scripted([step]).run });
      expect(reading.state).toBe('unknown');
    }
  });
});

describe('installHermesGatewayService', () => {
  const base = { launch, env: {} };

  it('does not install when a service is already installed', async () => {
    const s = scripted([ok(HOST_INSTALLED)]);
    const result = await installHermesGatewayService({ ...base, run: s.run });
    expect(result).toMatchObject({ ok: true, outcome: 'already-installed' });
    expect(s.calls).toHaveLength(1);
  });

  it.each([
    ['unavailable host', CONTAINER, 'unavailable'],
    ['unreadable status', PROBE_ERROR, 'status-unknown'],
  ])('does not install on an %s', async (_label, payload, code) => {
    const s = scripted([ok(payload, payload === PROBE_ERROR ? 1 : 0)]);
    const result = await installHermesGatewayService({ ...base, run: s.run });
    expect(result).toMatchObject({ ok: false, code });
    expect(s.calls).toHaveLength(1);
  });

  it('installs with the exact user-scope arguments and verifies afterwards', async () => {
    const s = scripted([ok(HOST_NOT_INSTALLED), ok('service installed'), ok(HOST_INSTALLED)]);
    const result = await installHermesGatewayService({ ...base, run: s.run });
    expect(result).toMatchObject({ ok: true, outcome: 'installed', status: { installed: true, enabled: true } });
    expect(args(s.calls[1]!)).toBe('gateway install --if-missing --start-now --start-on-login');
    expect(s.calls[1]!.timeoutMs).toBe(HERMES_GATEWAY_INSTALL_TIMEOUT_MS);
    expect(s.calls.flatMap((c) => c.args)).not.toEqual(expect.arrayContaining(['--force']));
  });

  it('lets an explicit install override a saved decline, which --if-missing would honour', async () => {
    const s = scripted([ok(HOST_DECLINED), ok(''), ok(HOST_INSTALLED)]);
    await installHermesGatewayService({ ...base, run: s.run });
    expect(args(s.calls[1]!)).toBe('gateway install --start-now --start-on-login');
  });

  it('reports a failed install with Hermes output, redacted and bounded', async () => {
    const noisy = `${'x'.repeat(5000)} token=sk-abcdefghijklmnopqrstuvwxyz0123456789 boom`;
    const s = scripted([ok(HOST_NOT_INSTALLED), { exitCode: 1, stdout: '', stderr: noisy }, ok(HOST_NOT_INSTALLED)]);
    const result = await installHermesGatewayService({ ...base, run: s.run });
    expect(result).toMatchObject({ ok: false, code: 'install-failed' });
    const message = (result as { message: string }).message;
    expect(message).toContain('boom');
    expect(message).not.toContain('sk-abcdefghijklmnopqrstuvwxyz0123456789');
    expect(message.length).toBeLessThan(1500);
  });

  it('fails when the post-install status does not show a service, even if install exited 0', async () => {
    const s = scripted([ok(HOST_NOT_INSTALLED), ok('done'), ok(HOST_NOT_INSTALLED)]);
    expect(await installHermesGatewayService({ ...base, run: s.run })).toMatchObject({ ok: false, code: 'verification-failed' });

    const unknown = scripted([ok(HOST_NOT_INSTALLED), ok('done'), ok(PROBE_ERROR, 1)]);
    expect(await installHermesGatewayService({ ...base, run: unknown.run })).toMatchObject({ ok: false, code: 'verification-failed' });
  });

  it('reports a timeout as a failure', async () => {
    const s = scripted([ok(HOST_NOT_INSTALLED), new HermesCommandTimeoutError(HERMES_GATEWAY_INSTALL_TIMEOUT_MS, '', ''), ok(HOST_NOT_INSTALLED)]);
    expect(await installHermesGatewayService({ ...base, run: s.run })).toMatchObject({ ok: false, code: 'install-failed' });
  });
});
