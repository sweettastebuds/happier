import type { CapabilityDetectResult } from '@/sync/api/capabilities/capabilitiesProtocol';

/** What the `cli.hermes` capability, requested with `includeGatewayService`, says about Hermes's own gateway service. */
export type HermesGatewayServiceState =
    | Readonly<{ kind: 'installed'; startsAtLogin: boolean }>
    | Readonly<{ kind: 'not-installed' }>
    | Readonly<{ kind: 'unavailable'; reason: string | null }>
    /** Hermes could not answer (probe failed, old Hermes, request failed): never shown as "not installed". */
    | Readonly<{ kind: 'unknown' }>
    /** Hermes is missing, or the daemon predates the option: show nothing. */
    | Readonly<{ kind: 'hidden' }>;

function asRecord(value: unknown): Record<string, unknown> | null {
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

export function readHermesGatewayServiceFromCapability(result: CapabilityDetectResult | undefined): HermesGatewayServiceState {
    if (!result || !result.ok) return { kind: 'unknown' };
    const data = asRecord(result.data);
    if (!data || data.available !== true) return { kind: 'hidden' };
    const service = asRecord(data.gatewayService);
    if (!service) return { kind: 'hidden' };
    const status = service.state === 'known' ? asRecord(service.status) : null;
    if (!status || typeof status.installed !== 'boolean' || typeof status.available !== 'boolean') return { kind: 'unknown' };
    if (status.installed) return { kind: 'installed', startsAtLogin: status.enabled === true };
    if (!status.available) return { kind: 'unavailable', reason: typeof status.reason === 'string' ? status.reason : null };
    return { kind: 'not-installed' };
}
