import { describe, expect, it, vi } from 'vitest';

import { logger } from '@/ui/logger';

import {
  HERMES_START_TIMEOUT_SECONDS,
  attachHermesGateway,
  buildHermesAttachArgs,
  isHermesGatewayUnavailableError,
  type HermesCommandInvocation,
  type HermesCommandResult,
  type HermesCommandRunner,
} from './attach';
import { HERMES_COMMAND_TIMEOUT_MS, runHermesCommand } from './runHermesCommand';

// Fixture provenance: the verdict shape is `hermes_cli/gateway_runtime_cli.py::cmd_gateway_attach`
// (Hermes 6b21d0564de0). No live capture exists (third-party binary execution was denied in the
// capture lane), so every payload below is derived from that source.
function attachPayload(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    state: 'ready',
    reason_code: null,
    endpoint: {
      profile_id: '/home/u/.hermes/profiles/work',
      instance_id: 'inst-1',
      authority_epoch: 3,
      runtime_protocol: 1,
      api_origin: 'http://127.0.0.1:9119',
      supervisor: 'manual',
      capabilities: ['durable-admission-v1', 'event-replay-v1'],
      control_home: '/home/u/.hermes',
      code_sha: 'abc123',
    },
    client_code_sha: 'abc123',
    url: 'ws://127.0.0.1:9119/api/ws',
    protocol: 'hermes-gateway-v1',
    protocols: ['hermes-gateway-v1', 'hermes-gateway-ticket.t-1'],
    ticket: 't-1',
    ...overrides,
  });
}

function fakeRunner(result: HermesCommandResult | Error) {
  const calls: HermesCommandInvocation[] = [];
  const run: HermesCommandRunner = async (invocation) => {
    calls.push(invocation);
    if (result instanceof Error) throw result;
    return result;
  };
  return { calls, run };
}

const launch = { command: 'hermes', args: [] as string[] };

describe('buildHermesAttachArgs', () => {
  it('asks Hermes to start a missing gateway within a deadline, never to recover, run or stop one', () => {
    for (const profile of [undefined, null, 'work']) {
      const args = buildHermesAttachArgs(profile, 22);
      expect(args).toContain('--start');
      expect(args.slice(args.indexOf('--timeout'))).toEqual(['--timeout', '22']);
      for (const forbidden of ['--recover', 'run', 'stop', 'restart']) expect(args).not.toContain(forbidden);
    }
  });

  it('selects a profile with -p before the subcommand and omits it for the active profile', () => {
    expect(buildHermesAttachArgs('work', 60)).toEqual(['-p', 'work', 'gateway', 'attach', '--json', '--start', '--timeout', '60']);
    expect(buildHermesAttachArgs(null, 60)).toEqual(['gateway', 'attach', '--json', '--start', '--timeout', '60']);
  });

  it('accepts exactly the profile ids Hermes itself accepts', () => {
    for (const good of ['default', 'work-2', 'a_b', '0x', 'a'.repeat(64)]) {
      expect(() => buildHermesAttachArgs(good, 60)).not.toThrow();
    }
  });

  it('rejects profile names that could be read as flags or paths', () => {
    for (const bad of ['--start', '-x', 'a b', '../x', '', 'Work', 'a.b', '_x', 'a'.repeat(65)]) {
      expect(() => buildHermesAttachArgs(bad, 60)).toThrow(/Hermes profile name/);
    }
  });
});

describe('attachHermesGateway', () => {
  it('parses the attach verdict into a connection target and endpoint identity', async () => {
    const { run, calls } = fakeRunner({ exitCode: 0, stdout: `${attachPayload()}\n`, stderr: '' });
    const attachment = await attachHermesGateway({ flow: 'session', launch, profile: 'work', env: { PATH: '/bin' }, run });

    expect(calls).toHaveLength(1);
    expect(calls[0]!.command).toBe('hermes');
    expect(calls[0]!.args).toEqual(['-p', 'work', 'gateway', 'attach', '--json', '--start', '--timeout', '60']);
    expect(attachment).toMatchObject({
      url: 'ws://127.0.0.1:9119/api/ws',
      ticket: 't-1',
      protocols: ['hermes-gateway-v1', 'hermes-gateway-ticket.t-1'],
      profileId: '/home/u/.hermes/profiles/work',
      instanceId: 'inst-1',
      runtimeProtocol: 1,
      capabilities: ['durable-admission-v1', 'event-replay-v1'],
      codeSha: 'abc123',
      clientCodeSha: 'abc123',
      codeDrift: false,
    });
  });

  it('logs one default-level line per successful attach: flow, profile, duration and instance, never the ticket, url or home path', async () => {
    const infoFile = vi.spyOn(logger, 'infoFile').mockImplementation(() => undefined);
    try {
      const { run } = fakeRunner({ exitCode: 0, stdout: attachPayload(), stderr: '' });
      await attachHermesGateway({ flow: 'picker', launch, profile: 'work', env: {}, run });

      expect(infoFile).toHaveBeenCalledTimes(1);
      const [message, fields] = infoFile.mock.calls[0]!;
      expect(message).toMatch(/hermes.*gateway attach/i);
      expect(fields).toEqual({ flow: 'picker', profile: 'work', durationMs: expect.any(Number), instanceId: 'inst-1' });
      const rendered = JSON.stringify(infoFile.mock.calls);
      for (const secret of ['ticket', '127.0.0.1', '/home/u']) expect(rendered).not.toContain(secret);
    } finally {
      infoFile.mockRestore();
    }
  });

  it('flags code drift when the gateway outlived a Hermes update', async () => {
    const { run } = fakeRunner({ exitCode: 0, stdout: attachPayload({ client_code_sha: 'new999' }), stderr: '' });
    const attachment = await attachHermesGateway({ flow: 'session', launch, env: {}, run });
    expect(attachment.codeDrift).toBe(true);
  });

  it('does not report drift when either side has no code identity', async () => {
    const { run } = fakeRunner({ exitCode: 0, stdout: attachPayload({ client_code_sha: null }), stderr: '' });
    expect((await attachHermesGateway({ flow: 'session', launch, env: {}, run })).codeDrift).toBe(false);
  });

  it.each([
    [2, 'invalid_invocation', /rejected/i],
    [3, 'incompatible', /update Hermes/i],
    [4, 'profile_mismatch', /profile/i],
    [5, 'gateway_not_running', /asked Hermes to start the gateway/i],
    [6, 'draining', /restarting|updating/i],
    [7, 'inaccessible', /not accessible/i],
  ] as const)('maps exit code %i to a user-facing %s error', async (exitCode, kind, message) => {
    const failure = JSON.stringify({ state: 'absent', reason_code: 'x', endpoint: null, message: 'gateway absent: x' });
    const { run } = fakeRunner({ exitCode, stdout: failure, stderr: 'gateway absent: x' });
    const error = await attachHermesGateway({ flow: 'session', launch, profile: 'work', env: {}, run }).catch((e: unknown) => e);
    expect(isHermesGatewayUnavailableError(error)).toBe(true);
    expect(error).toMatchObject({ kind, exitCode });
    expect((error as Error).message).toMatch(message);
  });

  it('says Happier asked Hermes to start the gateway, names the profile and points at Hermes diagnostics', async () => {
    const { run } = fakeRunner({ exitCode: 5, stdout: JSON.stringify({ state: 'absent', reason_code: 'deadline', message: 'gateway absent: deadline' }), stderr: '' });
    const error = (await attachHermesGateway({ flow: 'session', launch, profile: 'work', env: {}, run }).catch((e: unknown) => e)) as Error;
    expect(error.message).toContain('"work"');
    expect(error.message).toMatch(/asked Hermes to start the gateway/i);
    expect(error.message).toContain('gateway absent: deadline');
    expect(error.message).toContain('hermes gateway run');
    expect(error.message).not.toMatch(/never starts/i);
  });

  it('gives a session Hermes\' own 60s start default and a runner budget that outlasts it by the command allowance', async () => {
    const { run, calls } = fakeRunner({ exitCode: 0, stdout: attachPayload(), stderr: '' });
    await attachHermesGateway({ flow: 'session', launch, env: {}, run });
    expect(HERMES_START_TIMEOUT_SECONDS).toBe(60);
    expect(calls[0]!.args.slice(-2)).toEqual(['--timeout', '60']);
    expect(calls[0]!.timeoutMs).toBe(60_000 + HERMES_COMMAND_TIMEOUT_MS);
  });

  it('fits a bounded attach inside its budget: Hermes gets the budget minus the command allowance, always > 0', async () => {
    const seen: Array<{ timeout: number; kill: number | undefined }> = [];
    for (const budgetMs of [30_000, 10_000, 5_000, 1]) {
      const { run, calls } = fakeRunner({ exitCode: 0, stdout: attachPayload(), stderr: '' });
      await attachHermesGateway({ flow: 'session', launch, env: {}, run, budgetMs });
      seen.push({ timeout: Number(calls[0]!.args.at(-1)), kill: calls[0]!.timeoutMs });
    }
    expect(seen).toEqual([
      { timeout: 22, kill: 30_000 },
      { timeout: 5, kill: 10_000 },
      { timeout: 2.5, kill: 5_000 },
      { timeout: 0.0005, kill: 1 },
    ]);
  });

  it('keeps Happier-scoped variables out of the env of the gateway Hermes may start, without mutating the caller\'s env', async () => {
    const env = { HAPPIER_SERVER_URL: 'u', HAPPY_SESSION: 's', happier_lower: 'l', PATH: '/bin', HERMES_HOME: '/h' };
    const { run, calls } = fakeRunner({ exitCode: 0, stdout: attachPayload(), stderr: '' });
    await attachHermesGateway({ flow: 'session', launch, env, run });
    expect(calls[0]!.env).toEqual({ PATH: '/bin', HERMES_HOME: '/h' });
    expect(env).toEqual({ HAPPIER_SERVER_URL: 'u', HAPPY_SESSION: 's', happier_lower: 'l', PATH: '/bin', HERMES_HOME: '/h' });
  });

  it('rejects unparseable or ticketless success output instead of guessing', async () => {
    for (const stdout of ['not json', '[]', attachPayload({ ticket: undefined }), attachPayload({ url: undefined })]) {
      const { run } = fakeRunner({ exitCode: 0, stdout, stderr: '' });
      const error = await attachHermesGateway({ flow: 'session', launch, env: {}, run }).catch((e: unknown) => e);
      expect(error).toMatchObject({ kind: 'malformed_output' });
    }
  });

  it('reports a missing hermes executable as a launch failure', async () => {
    const enoent = Object.assign(new Error('spawn hermes ENOENT'), { code: 'ENOENT' });
    const { run } = fakeRunner(enoent);
    const error = await attachHermesGateway({ flow: 'session', launch, env: {}, run }).catch((e: unknown) => e);
    expect(error).toMatchObject({ kind: 'launch_failed' });
    expect((error as Error).message).toMatch(/Hermes CLI/);
  });

  it('never leaks the single-use ticket into error messages', async () => {
    const { run } = fakeRunner({ exitCode: 0, stdout: attachPayload({ url: undefined }), stderr: '' });
    const error = (await attachHermesGateway({ flow: 'session', launch, env: {}, run }).catch((e: unknown) => e)) as Error;
    expect(error.message).not.toContain('t-1');
  });
});

describe('runHermesCommand (process boundary)', () => {
  it('captures stdout, stderr and the exit code of a real child process', async () => {
    const result = await runHermesCommand({
      command: process.execPath,
      args: ['-e', "process.stdout.write('out');process.stderr.write('err');process.exit(5)"],
      env: process.env,
    });
    expect(result).toEqual({ exitCode: 5, stdout: 'out', stderr: 'err' });
  });

  it('kills a child that outlives its time budget and rejects with an observable timeout', async () => {
    let pid = 0;
    const started = Date.now();
    const error = await runHermesCommand({
      command: process.execPath,
      args: ['-e', "console.log(process.pid);setInterval(()=>{},1000)"],
      env: process.env,
      timeoutMs: 400,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toMatch(/timed out after 400ms/);
    expect(Date.now() - started).toBeLessThan(5_000);
    pid = Number(/\d+/.exec(String((error as { stdout?: string }).stdout ?? ''))?.[0] ?? 0);
    expect(pid).toBeGreaterThan(0);
    await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow());
  });

  it('kills the child and rejects when the caller aborts', async () => {
    const controller = new AbortController();
    const pending = runHermesCommand({
      command: process.execPath,
      args: ['-e', 'setInterval(()=>{},1000)'],
      env: process.env,
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 100);
    await expect(pending).rejects.toBeInstanceOf(Error);
  });

  it('rejects with the spawn error when the executable does not exist', async () => {
    await expect(runHermesCommand({
      command: 'definitely-not-a-real-hermes-binary',
      args: [],
      env: process.env,
    })).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
