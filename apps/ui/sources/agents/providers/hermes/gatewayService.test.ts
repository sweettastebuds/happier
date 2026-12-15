import { describe, expect, it } from 'vitest';

import { readHermesGatewayServiceFromCapability } from './gatewayService';

const detected = (data: unknown) => ({ ok: true as const, checkedAt: 1, data });
const known = (status: Record<string, unknown>) => detected({ available: true, gatewayService: { state: 'known', status } });
const host = { available: true, backend: 'systemd', choice: 'install', enabled: true, installed: true, managed: false, reason: null };

describe('readHermesGatewayServiceFromCapability', () => {
  it('reads the installed host, with and without start at login', () => {
    expect(readHermesGatewayServiceFromCapability(known(host))).toEqual({ kind: 'installed', startsAtLogin: true });
    expect(readHermesGatewayServiceFromCapability(known({ ...host, enabled: false }))).toEqual({ kind: 'installed', startsAtLogin: false });
  });

  it('reads a host that can install and one that cannot', () => {
    expect(readHermesGatewayServiceFromCapability(known({ ...host, installed: false, enabled: false, choice: null })))
      .toEqual({ kind: 'not-installed' });
    expect(readHermesGatewayServiceFromCapability(known({ ...host, available: false, installed: false, enabled: false, backend: null, reason: 'container' })))
      .toEqual({ kind: 'unavailable', reason: 'container' });
  });

  it('is unknown when Hermes could not answer, never "not installed"', () => {
    expect(readHermesGatewayServiceFromCapability(detected({ available: true, gatewayService: { state: 'unknown', message: 'x' } })))
      .toEqual({ kind: 'unknown' });
    expect(readHermesGatewayServiceFromCapability({ ok: false, checkedAt: 1, error: { message: 'boom' } })).toEqual({ kind: 'unknown' });
    expect(readHermesGatewayServiceFromCapability(undefined)).toEqual({ kind: 'unknown' });
  });

  it('hides the option when Hermes is missing or the daemon predates it', () => {
    expect(readHermesGatewayServiceFromCapability(detected({ available: false }))).toEqual({ kind: 'hidden' });
    expect(readHermesGatewayServiceFromCapability(detected({ available: true }))).toEqual({ kind: 'hidden' });
  });
});
