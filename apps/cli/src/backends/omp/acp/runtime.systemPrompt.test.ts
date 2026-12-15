import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Credentials } from '@/persistence';
import type { CatalogAcpRuntimeCreateCall } from '@/testkit/backends/catalogAcpRuntime';
import { createCatalogAcpBackendSpy, createMessageBufferFixture, createSessionProviderInputConsumerFixture } from '@/testkit/backends/catalogAcpRuntime';
import { createApprovedPermissionHandler } from '@/testkit/backends/permissionHandler';
import { createApiSessionClientFixture } from '@/testkit/backends/sessionFixtures';

import { createOmpAcpRuntime } from './runtime';

const credentials: Credentials = {
  token: 'test-token',
  encryption: { type: 'legacy', secret: new Uint8Array([1]) },
};

async function spawnPromptFor(toolDelivery: 'shell_bridge' | 'unsupported'): Promise<string | undefined> {
  const createCalls: CatalogAcpRuntimeCreateCall[] = [];
  createCatalogAcpBackendSpy(createCalls);
  const session = Object.assign(createApiSessionClientFixture(), { sessionId: 'happy-session-omp' });
  const runtime = createOmpAcpRuntime({
    directory: '/tmp/omp-repo',
    machineId: 'machine-omp',
    session,
    messageBuffer: createMessageBufferFixture(),
    mcpServers: {},
    permissionHandler: createApprovedPermissionHandler(),
    onThinkingChange() {},
    getPermissionMode: () => 'default',
    providerInputConsumer: createSessionProviderInputConsumerFixture(),
    credentials,
    accountSettings: {},
    toolDelivery,
  });
  await runtime.startOrLoad({});
  return createCalls[0]?.appendSystemPromptText;
}

describe('OMP ACP runtime spawn system prompt', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('delivers the bridge rename command for this session and directory at spawn', async () => {
    const prompt = await spawnPromptFor('shell_bridge');
    expect(prompt).toContain("'--session-id' 'happy-session-omp'");
    expect(prompt).toContain("'--directory' '/tmp/omp-repo'");
    expect(prompt).toContain("'--tool' 'change_title'");
    expect(prompt).not.toContain('mcp__happier__change_title');
  });

  it('asks for no Happier tools when delivery resolved to unsupported', async () => {
    const prompt = await spawnPromptFor('unsupported');
    expect(prompt ?? '').not.toContain('change_title');
    expect(prompt ?? '').not.toContain('happier tools');
    expect(prompt ?? '').not.toContain('Happier-Managed Runs');
  });
});
