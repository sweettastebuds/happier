import * as React from 'react';

import { Item } from '@/components/ui/lists/Item';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { Modal } from '@/modal';
import { machineCapabilitiesDetect, machineCapabilitiesInvoke } from '@/sync/ops';
import { t } from '@/text';

import { readHermesGatewayServiceFromCapability, type HermesGatewayServiceState } from './gatewayService';

// `hermes gateway service-status` runs a few service-manager probes, slower than the default capability probe.
const STATUS_TIMEOUT_MS = 12_000;
// Hermes's install runs up to three service-manager calls of 30 s each; the daemon allows it 120 s.
const INSTALL_TIMEOUT_MS = 130_000;

type SectionState =
    | Readonly<{ phase: 'loading' }>
    | Readonly<{ phase: 'ready'; service: HermesGatewayServiceState }>
    | Readonly<{ phase: 'installing' }>
    | Readonly<{ phase: 'failed'; message: string }>;

function useHermesGatewayService(machineId: string | null, serverId: string | null) {
    const [state, setState] = React.useState<SectionState>({ phase: 'loading' });
    const latest = React.useRef(0);

    const refresh = React.useCallback(async () => {
        const token = ++latest.current;
        if (!machineId) {
            setState({ phase: 'ready', service: { kind: 'hidden' } });
            return;
        }
        setState({ phase: 'loading' });
        let service: HermesGatewayServiceState = { kind: 'unknown' };
        try {
            const result = await machineCapabilitiesDetect(
                machineId,
                { requests: [{ id: 'cli.hermes', params: { includeGatewayService: true } }], bypassCache: true },
                { timeoutMs: STATUS_TIMEOUT_MS, serverId },
            );
            if (result.supported) service = readHermesGatewayServiceFromCapability(result.response.results['cli.hermes']);
        } catch {
            // An RPC failure reads as unknown, which offers Retry.
        }
        if (token === latest.current) setState({ phase: 'ready', service });
    }, [machineId, serverId]);

    React.useEffect(() => {
        void refresh();
        return () => { latest.current += 1; };
    }, [refresh]);

    const install = React.useCallback(async () => {
        if (!machineId) return;
        const confirmed = await Modal.confirm(
            t('settingsProviders.hermesGatewayService.confirmTitle'),
            t('settingsProviders.hermesGatewayService.confirmMessage'),
            { confirmText: t('settingsProviders.hermesGatewayService.confirmButton') },
        );
        if (!confirmed) return;
        const token = ++latest.current;
        setState({ phase: 'installing' });
        let message = t('settingsProviders.hermesGatewayService.failedFallback');
        try {
            const result = await machineCapabilitiesInvoke(
                machineId,
                { id: 'cli.hermes', method: 'installGatewayService' },
                { timeoutMs: INSTALL_TIMEOUT_MS, serverId },
            );
            if (result.supported && result.response.ok) {
                await refresh();
                return;
            }
            if (result.supported && !result.response.ok) message = result.response.error.message;
        } catch {
            // Falls through to the failed state with the generic reason.
        }
        if (token === latest.current) setState({ phase: 'failed', message });
    }, [machineId, serverId, refresh]);

    return { state, refresh, install } as const;
}

function reasonText(reason: string | null): string {
    switch (reason) {
        case 'container': return t('settingsProviders.hermesGatewayService.unavailableContainer');
        case 'managed': return t('settingsProviders.hermesGatewayService.unavailableManaged');
        default: return t('settingsProviders.hermesGatewayService.unavailableOther');
    }
}

export function HermesGatewayServiceSection(props: Readonly<{
    providerId: string;
    machineId?: string | null;
    serverId?: string | null;
}>) {
    const { state, refresh, install } = useHermesGatewayService(props.machineId ?? null, props.serverId ?? null);
    const prefix = 'settingsProviders.hermesGatewayService' as const;

    if (state.phase === 'ready' && state.service.kind === 'hidden') return null;

    return (
        <ItemGroup title={t(`${prefix}.title`)} footer={t(`${prefix}.footer`)}>
            {state.phase === 'loading' ? (
                <Item testID="hermes-gateway-service-loading" title={t(`${prefix}.checking`)} loading showChevron={false} mode="info" />
            ) : null}
            {state.phase === 'installing' ? (
                <Item testID="hermes-gateway-service-installing" title={t(`${prefix}.installing`)} loading showChevron={false} mode="info" />
            ) : null}
            {state.phase === 'failed' ? (
                <>
                    <Item
                        testID="hermes-gateway-service-failed"
                        title={t(`${prefix}.failedTitle`)}
                        subtitle={state.message}
                        subtitleLines={0}
                        showChevron={false}
                        mode="info"
                    />
                    <Item
                        testID="hermes-gateway-service-install"
                        title={t(`${prefix}.retry`)}
                        onPress={() => { void install(); }}
                        showChevron={false}
                    />
                </>
            ) : null}
            {state.phase === 'ready' && state.service.kind === 'installed' ? (
                <Item
                    testID="hermes-gateway-service-installed"
                    title={t(`${prefix}.installed`)}
                    subtitle={state.service.startsAtLogin ? t(`${prefix}.startsAtLogin`) : t(`${prefix}.notAtLogin`)}
                    subtitleLines={0}
                    showChevron={false}
                    mode="info"
                />
            ) : null}
            {state.phase === 'ready' && state.service.kind === 'not-installed' ? (
                <Item
                    testID="hermes-gateway-service-install"
                    title={t(`${prefix}.install`)}
                    subtitle={t(`${prefix}.installSubtitle`)}
                    subtitleLines={0}
                    onPress={() => { void install(); }}
                    showChevron={false}
                />
            ) : null}
            {state.phase === 'ready' && state.service.kind === 'unavailable' ? (
                <Item
                    testID="hermes-gateway-service-unavailable"
                    title={t(`${prefix}.unavailable`)}
                    subtitle={reasonText(state.service.reason)}
                    subtitleLines={0}
                    showChevron={false}
                    mode="info"
                />
            ) : null}
            {state.phase === 'ready' && state.service.kind === 'unknown' ? (
                <>
                    <Item
                        testID="hermes-gateway-service-unknown"
                        title={t(`${prefix}.unknown`)}
                        subtitle={t(`${prefix}.unknownSubtitle`)}
                        subtitleLines={0}
                        showChevron={false}
                        mode="info"
                    />
                    <Item
                        testID="hermes-gateway-service-retry"
                        title={t(`${prefix}.retry`)}
                        onPress={() => { void refresh(); }}
                        showChevron={false}
                    />
                </>
            ) : null}
        </ItemGroup>
    );
}
