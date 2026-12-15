import { describe, expect, it } from 'vitest';

import { resolveAgentToolsDelivery } from './resolveAgentToolsDelivery';
import { isPosixShellBridgeAvailable } from './posixShellBridgeAvailability';

describe('resolveAgentToolsDelivery', () => {
  it('suppresses shell-bridge delivery when its provider-owned runtime prerequisite is unavailable', () => {
    expect(resolveAgentToolsDelivery('pi', {
      platform: 'win32',
      environmentVariables: {
        ProgramFiles: 'Z:\\missing-program-files',
        'ProgramFiles(x86)': 'Z:\\missing-program-files-x86',
        USERPROFILE: 'Z:\\missing-home',
        PATH: '',
      },
      directory: 'Z:\\missing-workspace',
    }, () => false)).toBe('unsupported');
  });

  it('preserves the manifest delivery for providers without runtime shell prerequisites', () => {
    expect(resolveAgentToolsDelivery('claude', {
      platform: 'win32',
      environmentVariables: {},
    })).toBe('native_mcp');
  });

  it.each(['hermes', 'omp'] as const)('delivers %s tools through the shell bridge on POSIX and resolves unsupported on Windows', (agentId) => {
    expect(resolveAgentToolsDelivery(agentId, { platform: 'linux' }, isPosixShellBridgeAvailable)).toBe('shell_bridge');
    expect(resolveAgentToolsDelivery(agentId, { platform: 'darwin' }, isPosixShellBridgeAvailable)).toBe('shell_bridge');
    expect(resolveAgentToolsDelivery(agentId, { platform: 'win32' }, isPosixShellBridgeAvailable)).toBe('unsupported');
  });
});
