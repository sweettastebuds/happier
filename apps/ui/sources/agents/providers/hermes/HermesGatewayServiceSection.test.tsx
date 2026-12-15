import * as React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const detect = vi.hoisted(() => vi.fn());
const invoke = vi.hoisted(() => vi.fn());
const confirm = vi.hoisted(() => vi.fn());

vi.mock('react-native', async () => {
    const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
    return createReactNativeWebMock();
});
vi.mock('@expo/vector-icons', async () => ({
    ...(await import('@/dev/testkit/mocks/icons')).createExpoVectorIconsMock(),
    Octicons: () => null,
}));
vi.mock('@/text', async () => {
    const { createTextModuleMock } = await import('@/dev/testkit/mocks/text');
    return createTextModuleMock({ translate: (key: string) => key });
});
// Network boundary: the machine RPC behind capability detection and invocation.
vi.mock('@/sync/ops', () => ({ machineCapabilitiesDetect: detect, machineCapabilitiesInvoke: invoke }));
vi.mock('react-native-unistyles', async () => {
    const { createUnistylesMock } = await import('@/dev/testkit/mocks/unistyles');
    return createUnistylesMock();
});
vi.mock('react-native-reanimated', async () => {
    const { createReanimatedModuleMock } = await import('@/dev/testkit/mocks/reanimated');
    return createReanimatedModuleMock();
});
vi.mock('@/modal', async () => {
    const { createModalModuleMock } = await import('@/dev/testkit/mocks/modal');
    return createModalModuleMock({ spies: { confirm } }).module;
});

const host = { available: true, backend: 'systemd', choice: 'install', enabled: true, installed: true, managed: false, reason: null };
const notInstalled = { ...host, installed: false, enabled: false, choice: null };
const detectResponse = (data: unknown) => ({
    supported: true,
    response: { protocolVersion: 1, results: { 'cli.hermes': { ok: true, checkedAt: 1, data } } },
});
const known = (status: unknown) => detectResponse({ available: true, gatewayService: { state: 'known', status } });

async function render(props: { machineId: string | null } = { machineId: 'm1' }) {
    const { HermesGatewayServiceSection } = await import('./HermesGatewayServiceSection');
    const { renderScreen } = await import('@/dev/testkit');
    return await renderScreen(React.createElement(HermesGatewayServiceSection, { providerId: 'hermes', serverId: 's1', ...props }));
}

describe('HermesGatewayServiceSection', () => {
    beforeEach(() => { detect.mockReset(); invoke.mockReset(); confirm.mockReset(); });

    it('shows an installed service as installed with no Install button, and never invokes anything', async () => {
        detect.mockResolvedValue(known(host));
        const screen = await render();
        await vi.waitFor(() => expect(screen.findByTestId('hermes-gateway-service-installed')).toBeTruthy());
        expect(screen.findByTestId('hermes-gateway-service-install')).toBeNull();
        expect(detect).toHaveBeenCalledWith(
            'm1',
            expect.objectContaining({ requests: [{ id: 'cli.hermes', params: { includeGatewayService: true } }], bypassCache: true }),
            expect.objectContaining({ serverId: 's1' }),
        );
        expect(invoke).not.toHaveBeenCalled();
    });

    it('offers Install when none is installed, installs only after confirmation, then re-reads the status', async () => {
        detect.mockResolvedValueOnce(known(notInstalled)).mockResolvedValueOnce(known(host));
        invoke.mockResolvedValue({ supported: true, response: { ok: true, result: { outcome: 'installed', status: host } } });
        const screen = await render();
        await vi.waitFor(() => expect(screen.findByTestId('hermes-gateway-service-install')).toBeTruthy());

        confirm.mockResolvedValueOnce(false);
        screen.pressByTestId('hermes-gateway-service-install');
        await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
        expect(invoke).not.toHaveBeenCalled();

        confirm.mockResolvedValueOnce(true);
        screen.pressByTestId('hermes-gateway-service-install');
        await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
        expect(invoke).toHaveBeenCalledWith('m1', { id: 'cli.hermes', method: 'installGatewayService' }, expect.objectContaining({ serverId: 's1' }));
        await vi.waitFor(() => expect(screen.findByTestId('hermes-gateway-service-installed')).toBeTruthy());
        expect(screen.findByTestId('hermes-gateway-service-install')).toBeNull();
    });

    it('shows the reason an install failed and offers to try again', async () => {
        detect.mockResolvedValue(known(notInstalled));
        confirm.mockResolvedValue(true);
        invoke.mockResolvedValue({ supported: true, response: { ok: false, error: { message: 'systemctl exploded', code: 'install-failed' } } });
        const screen = await render();
        await vi.waitFor(() => expect(screen.findByTestId('hermes-gateway-service-install')).toBeTruthy());
        screen.pressByTestId('hermes-gateway-service-install');
        await vi.waitFor(() => expect(screen.findByTestId('hermes-gateway-service-failed')).toBeTruthy());
        expect(screen.getTextContent()).toContain('systemctl exploded');
        expect(screen.findByTestId('hermes-gateway-service-install')).toBeTruthy();
    });

    it('shows unknown with Retry when the status cannot be read, and does not offer Install', async () => {
        detect.mockResolvedValueOnce(detectResponse({ available: true, gatewayService: { state: 'unknown', message: 'x' } })).mockResolvedValueOnce(known(host));
        const screen = await render();
        await vi.waitFor(() => expect(screen.findByTestId('hermes-gateway-service-unknown')).toBeTruthy());
        expect(screen.findByTestId('hermes-gateway-service-install')).toBeNull();
        screen.pressByTestId('hermes-gateway-service-retry');
        await vi.waitFor(() => expect(screen.findByTestId('hermes-gateway-service-installed')).toBeTruthy());
    });

    it('explains an unavailable machine and renders nothing for an older daemon', async () => {
        detect.mockResolvedValue(known({ ...notInstalled, available: false, backend: null, reason: 'container' }));
        const unavailable = await render();
        await vi.waitFor(() => expect(unavailable.findByTestId('hermes-gateway-service-unavailable')).toBeTruthy());
        expect(unavailable.findByTestId('hermes-gateway-service-install')).toBeNull();

        detect.mockResolvedValue(detectResponse({ available: true }));
        const old = await render();
        await vi.waitFor(() => expect(detect).toHaveBeenCalledTimes(2));
        expect(old.findByTestId('hermes-gateway-service-installed')).toBeNull();
        expect(old.findByTestId('hermes-gateway-service-unknown')).toBeNull();
    });
});
