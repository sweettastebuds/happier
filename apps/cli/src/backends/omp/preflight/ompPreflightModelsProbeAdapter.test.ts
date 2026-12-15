import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { writeExecutableShimSync } from '@/testkit/fs/executableShim';
import { logger } from '@/ui/logger';
import { writeFakeOmpRpcChild } from '@/backends/pi/rpc/fakeOmpRpcChild.testkit';

import { agent } from '../index';

// The omp CLI is the only mocked boundary; launch resolution, the pi RPC transport, frame
// reassembly and model projection all run for real.
describe('omp preflight models probe', () => {
  const directories: string[] = [];
  afterEach(() => {
    vi.restoreAllMocks();
    for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
  });

  async function probe(env: Record<string, string>) {
    const directory = mkdtempSync(join(tmpdir(), 'happier-omp-preflight-'));
    directories.push(directory);
    const script = writeFakeOmpRpcChild(directory);
    const command = writeExecutableShimSync({
      dir: directory,
      fileName: process.platform === 'win32' ? 'omp.cmd' : 'omp',
      contents: process.platform === 'win32'
        ? `@echo off\r\n"${process.execPath}" "${script}" %*\r\n`
        : `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`,
    });
    const logPath = join(directory, 'log.jsonl');
    const adapter = await agent.getPreflightSessionControlsProbeAdapter?.();
    const result = await adapter?.probeModelsRaw?.({
      cwd: directory, timeoutMs: 10_000, bypassCache: true,
      processEnv: { ...process.env, HAPPIER_OMP_PATH: command, OMP_FAKE_LOG: logPath, ...env },
    });
    expect(adapter?.probeModelsRaw, 'omp registers a preflight models adapter instead of the generic startSession probe').toBeDefined();
    const log = readFileSync(logPath, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    return { adapter, result, log };
  }

  it('lists models with a one-shot sessionless rpc process', async () => {
    const { adapter, result, log } = await probe({ OMP_FAKE_MODEL_COUNT: '2' });
    expect(adapter?.failureCacheStrategy).toBe('cooldown');
    expect(result).toEqual([
      expect.objectContaining({ id: 'prov-0/model-0', description: 'prov-0', modelOptions: [expect.objectContaining({ id: 'reasoning_effort' })] }),
      expect.objectContaining({ id: 'prov-1/model-1', description: 'prov-1' }),
    ]);
    expect(log[0].argv).toEqual(expect.arrayContaining(['--mode', 'rpc', '--no-session']));
    expect(log.filter((e) => e.kind === 'command').map((e) => e.command.type))
      .not.toEqual(expect.arrayContaining(['new_session']));
  });

  it('reassembles a catalog above the 1 MiB frame limit over protocol v2', async () => {
    const { result, log } = await probe({ OMP_FAKE_MODEL_COUNT: '7000' });
    expect(result).toHaveLength(7000);
    expect(log.filter((e) => e.kind === 'command').map((e) => e.command.type)).toContain('negotiate_protocol');
  });

  it('warns visibly and returns null when only protocol v1 is available for an oversized catalog', async () => {
    const warn = vi.spyOn(logger, 'warnFile').mockImplementation(() => undefined);
    const { result } = await probe({ OMP_FAKE_MODEL_COUNT: '7000', OMP_FAKE_PROTOCOLS: '1' });
    expect(result).toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[omp]'), expect.objectContaining({ message: expect.stringContaining('transport limit') }));
  });
});
