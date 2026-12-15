import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { AgentMessage } from '@/agent/core';
import { PiRpcBackend } from './PiRpcBackend';
import { writeFakeOmpRpcChild } from './fakeOmpRpcChild.testkit';

describe('PiRpcBackend RPC protocol v2', () => {
  const directories: string[] = [];
  const backends: PiRpcBackend[] = [];
  afterEach(async () => {
    await Promise.all(backends.splice(0).map((backend) => backend.dispose()));
    for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
  });

  function create(flavor: 'omp' | 'pi', env: Record<string, string> = {}) {
    const directory = mkdtempSync(join(tmpdir(), 'happier-pi-v2-'));
    directories.push(directory);
    const logPath = join(directory, 'log.jsonl');
    const backend = new PiRpcBackend({
      flavor, cwd: directory, command: process.execPath, args: [writeFakeOmpRpcChild(directory)],
      env: { OMP_FAKE_LOG: logPath, ...env },
    });
    backends.push(backend);
    const messages: AgentMessage[] = [];
    backend.onMessage((message) => { messages.push(message); });
    const commands = () => readFileSync(logPath, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
      .filter((e) => e.kind === 'command').map((e) => e.command.type as string);
    return { backend, messages, commands };
  }

  it('publishes an omp session catalog larger than one frame from rpc_chunk frames', async () => {
    const { backend, messages, commands } = create('omp', { OMP_FAKE_MODEL_COUNT: '7000' });
    await backend.startSession();
    expect(await backend.waitForSessionModels()).toBe(true);
    const state = messages.filter((m) => m.type === 'event' && m.name === 'session_models_state');
    expect((state.at(-1) as any).payload.availableModels).toHaveLength(7000);
    expect(commands()).toContain('negotiate_protocol');
  });

  it('never negotiates protocol v2 for the pi flavor, even if a ready frame advertises it', async () => {
    const { backend, commands } = create('pi');
    await backend.startSession();
    expect(commands()).not.toContain('negotiate_protocol');
  });
});
