/**
 * Hermes's own gateway service (a systemd user unit, launchd agent or Windows task) as an option.
 *
 * Contract source: Hermes v1.0.4 `hermes_cli/gateway_setup_service.py` and `gateway.py::_cmd_install`.
 * - `gateway service-status --json` is read-only. A probe failure exits 1 (`reason: "error"`) and an
 *   older Hermes without the verb fails argument parsing; both read as unknown, never as "not installed".
 * - `gateway install` with explicit flags never prompts (a non-TTY stdin takes the non-interactive path).
 *   It writes the unit, enables it, enables linger, then runs `systemctl start`. Each systemctl call has a
 *   30 s ceiling in Hermes (`daemon-reload`, `enable`, `start`).
 * - If a gateway is already running, the new service does not start a second one: under a supervisor
 *   `gateway run` attaches to the host gateway and exits 75, which systemd retries until that gateway
 *   (an on-demand one exits after its idle timeout) is gone.
 * - Install also replaces an older Hermes gateway service without asking when stdin is not a TTY: a legacy
 *   systemd `hermes.service` is removed (gateway.py `systemd_install`, `has_legacy_hermes_units`) and a legacy
 *   Windows `.cmd` startup entry is rewritten. `service-status` ignores those (`_is_service_installed` checks
 *   only the current unit), so install is reachable on such a host; the UI confirm text says so.
 * Happier uses the default profile only: a named profile is served by the host gateway.
 */
import { redactBugReportSensitiveText, trimBugReportTextToMaxBytes } from '@happier-dev/protocol';

import type { HermesCommandRunner } from '../gateway/attach';

type Launch = Readonly<{ command: string; args: readonly string[] }>;

export type HermesGatewayServiceStatus = Readonly<{
  available: boolean;
  backend: string | null;
  installed: boolean;
  enabled: boolean;
  choice: 'install' | 'decline' | null;
  managed: boolean;
  reason: string | null;
}>;

export type HermesGatewayServiceReading =
  | Readonly<{ state: 'known'; status: HermesGatewayServiceStatus }>
  | Readonly<{ state: 'unknown'; message: string }>;

export type HermesGatewayServiceInstallResult =
  | Readonly<{ ok: true; outcome: 'installed' | 'already-installed'; status: HermesGatewayServiceStatus }>
  | Readonly<{ ok: false; code: 'unavailable' | 'status-unknown' | 'install-failed' | 'verification-failed'; message: string }>;

/**
 * Three systemctl calls at Hermes's 30 s ceiling each (daemon-reload, enable, start) plus 30 s for the
 * interpreter start, linger and legacy-unit cleanup.
 */
export const HERMES_GATEWAY_INSTALL_TIMEOUT_MS = 120_000;
const OUTPUT_MAX_BYTES = 600;

function parseStatus(stdout: string): HermesGatewayServiceStatus | null {
  let raw: unknown;
  try {
    raw = JSON.parse(stdout.trim().split(/\r?\n/).pop() ?? '');
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.available !== 'boolean' || typeof o.installed !== 'boolean' || typeof o.enabled !== 'boolean') return null;
  return {
    available: o.available,
    backend: typeof o.backend === 'string' ? o.backend : null,
    installed: o.installed,
    enabled: o.enabled,
    choice: o.choice === 'install' || o.choice === 'decline' ? o.choice : null,
    managed: o.managed === true,
    reason: typeof o.reason === 'string' ? o.reason : null,
  };
}

function boundedOutput(text: string): string {
  return trimBugReportTextToMaxBytes(redactBugReportSensitiveText(text), OUTPUT_MAX_BYTES).trim();
}

function describeFailure(error: unknown): string {
  return boundedOutput(error instanceof Error ? error.message : String(error));
}

export async function readHermesGatewayService(params: Readonly<{
  launch: Launch;
  env: NodeJS.ProcessEnv;
  run: HermesCommandRunner;
  signal?: AbortSignal;
}>): Promise<HermesGatewayServiceReading> {
  try {
    const result = await params.run({
      command: params.launch.command,
      args: [...params.launch.args, 'gateway', 'service-status', '--json'],
      env: params.env,
      signal: params.signal,
    });
    const status = result.exitCode === 0 ? parseStatus(result.stdout) : null;
    if (status) return { state: 'known', status };
    return { state: 'unknown', message: 'Hermes could not report its gateway service status (an older Hermes may not support it).' };
  } catch (error) {
    return { state: 'unknown', message: describeFailure(error) };
  }
}

export async function installHermesGatewayService(params: Readonly<{
  launch: Launch;
  env: NodeJS.ProcessEnv;
  run: HermesCommandRunner;
  signal?: AbortSignal;
}>): Promise<HermesGatewayServiceInstallResult> {
  const before = await readHermesGatewayService(params);
  if (before.state === 'unknown') return { ok: false, code: 'status-unknown', message: before.message };
  if (before.status.installed) return { ok: true, outcome: 'already-installed', status: before.status };
  if (!before.status.available) {
    return { ok: false, code: 'unavailable', message: before.status.reason ?? 'unavailable' };
  }

  // `--if-missing` honours a saved "decline" from Hermes setup; this click is the explicit opt-in that
  // overrides it, and the status read above already established that nothing is installed.
  const ifMissing = before.status.choice === 'decline' ? [] : ['--if-missing'];
  let installFailure: string | null = null;
  try {
    const result = await params.run({
      command: params.launch.command,
      args: [...params.launch.args, 'gateway', 'install', ...ifMissing, '--start-now', '--start-on-login'],
      env: params.env,
      signal: params.signal,
      timeoutMs: HERMES_GATEWAY_INSTALL_TIMEOUT_MS,
    });
    if (result.exitCode !== 0) {
      installFailure = boundedOutput(`${result.stderr}\n${result.stdout}`) || `Hermes exited with code ${result.exitCode ?? 'unknown'}.`;
    }
  } catch (error) {
    installFailure = describeFailure(error);
  }

  const after = await readHermesGatewayService({ ...params, signal: undefined });
  if (installFailure !== null) return { ok: false, code: 'install-failed', message: installFailure };
  if (after.state === 'known' && after.status.installed) return { ok: true, outcome: 'installed', status: after.status };
  return {
    ok: false,
    code: 'verification-failed',
    message: after.state === 'unknown' ? after.message : 'Hermes finished, but no gateway service is installed.',
  };
}
