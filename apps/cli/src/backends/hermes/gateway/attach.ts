/**
 * `hermes [-p <profile>] gateway attach --json --start --timeout <s>`: the only way Happier reaches Hermes.
 *
 * Happier attaches to the profile's gateway and, when none is running, asks Hermes to start one
 * (`--start`; Hermes spawns it detached or uses its installed service, and arbitrates concurrent
 * starts itself). It never passes `--recover` and never runs, stops or restarts a gateway itself.
 * A ticket is single-use (30 s), so every (re)connect must attach again.
 *
 * Contract source: Hermes `hermes_cli/gateway_runtime_cli.py` (6b21d0564de0).
 */
import { logger } from '@/ui/logger';

import { HERMES_COMMAND_TIMEOUT_MS } from './runHermesCommand';

export type HermesCommandInvocation = Readonly<{
  command: string;
  args: readonly string[];
  env: NodeJS.ProcessEnv;
  signal?: AbortSignal;
  /** Overrides the runner's default time budget. */
  timeoutMs?: number;
}>;

export type HermesCommandResult = Readonly<{
  exitCode: number | null;
  stdout: string;
  stderr: string;
}>;

/** Child-process boundary; production uses `runHermesCommand`. */
export type HermesCommandRunner = (invocation: HermesCommandInvocation) => Promise<HermesCommandResult>;

export type HermesGatewayUnavailableKind =
  | 'invalid_profile'
  | 'launch_failed'
  | 'invalid_invocation'
  | 'incompatible'
  | 'profile_mismatch'
  | 'gateway_not_running'
  | 'draining'
  | 'inaccessible'
  | 'malformed_output';

export class HermesGatewayUnavailableError extends Error {
  readonly kind: HermesGatewayUnavailableKind;
  readonly exitCode: number | null;

  constructor(kind: HermesGatewayUnavailableKind, message: string, exitCode: number | null = null) {
    super(message);
    this.name = 'HermesGatewayUnavailableError';
    this.kind = kind;
    this.exitCode = exitCode;
  }
}

export function isHermesGatewayUnavailableError(error: unknown): error is HermesGatewayUnavailableError {
  return error instanceof HermesGatewayUnavailableError;
}

export type HermesGatewayAttachment = Readonly<{
  url: string;
  /** Single-use credential. Never log it or put it in an error message. */
  ticket: string;
  protocol: string;
  protocols: readonly string[];
  /** Owner-side profile identity: the profile's home path, not the `-p` name. */
  profileId: string;
  instanceId: string | null;
  runtimeProtocol: number | null;
  capabilities: readonly string[];
  codeSha: string | null;
  clientCodeSha: string | null;
  /** The gateway outlived `hermes update`: the user must restart it. */
  codeDrift: boolean;
}>;

/** Hermes `PROFILE_ID_RE` (hermes_constants.py, 6b21d0564de0): the only profile ids `hermes -p` accepts. */
export const HERMES_PROFILE_ID_SOURCE = '[a-z0-9][a-z0-9_-]{0,63}';
const HERMES_PROFILE_NAME = new RegExp(`^${HERMES_PROFILE_ID_SOURCE}$`);

export function assertValidHermesProfileName(profile: string): void {
  if (!HERMES_PROFILE_NAME.test(profile)) {
    throw new HermesGatewayUnavailableError('invalid_profile', `Invalid Hermes profile name: ${JSON.stringify(profile)}`);
  }
}

/** Hermes' own default start deadline for `gateway attach --start` (`--timeout`, seconds). */
export const HERMES_START_TIMEOUT_SECONDS = 60;

export function buildHermesAttachArgs(profile: string | null | undefined, startTimeoutSeconds: number): string[] {
  const attach = ['gateway', 'attach', '--json', '--start', '--timeout', String(startTimeoutSeconds)];
  if (profile === undefined || profile === null) return attach;
  assertValidHermesProfileName(profile);
  return ['-p', profile, ...attach];
}

/**
 * Hermes' start deadline and the runner's kill budget for one attach. The kill budget always outlasts
 * the Hermes deadline by the command allowance, so Hermes reports its own verdict. With no `budgetMs`
 * (a session) Hermes' default applies; with one (the model picker's remaining probe budget) the whole
 * attach fits inside it, handing Hermes the budget minus the command allowance, or half of it when
 * the budget is smaller than the allowance.
 */
export function resolveHermesAttachBudget(budgetMs?: number): Readonly<{ startTimeoutSeconds: number; killBudgetMs: number }> {
  if (budgetMs === undefined) {
    return { startTimeoutSeconds: HERMES_START_TIMEOUT_SECONDS, killBudgetMs: HERMES_START_TIMEOUT_SECONDS * 1000 + HERMES_COMMAND_TIMEOUT_MS };
  }
  const killBudgetMs = Math.max(1, Math.floor(budgetMs));
  return { startTimeoutSeconds: Math.max(killBudgetMs - HERMES_COMMAND_TIMEOUT_MS, killBudgetMs / 2) / 1000, killBudgetMs };
}

function describeProfile(profile: string | null | undefined): string {
  return profile ? `Hermes profile "${profile}"` : 'the active Hermes profile';
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function parseJsonObject(stdout: string): Record<string, unknown> | null {
  const text = stdout.trim();
  if (!text) return null;
  try {
    return asRecord(JSON.parse(text));
  } catch {
    return null;
  }
}

function failureForExitCode(exitCode: number | null, profile: string | null | undefined, verdict: Record<string, unknown> | null): HermesGatewayUnavailableError {
  const label = describeProfile(profile);
  const detail = asString(verdict?.detail);
  const suffix = detail ? ` (${detail})` : '';
  const reason = asString(verdict?.message) ?? asString(verdict?.reason_code);
  const startSuffix = reason ? ` Hermes said: ${reason}.` : '';
  switch (exitCode) {
    case 2:
      return new HermesGatewayUnavailableError('invalid_invocation', `Hermes rejected the gateway attach request for ${label}.`, exitCode);
    case 3:
      return new HermesGatewayUnavailableError('incompatible', `The Hermes gateway for ${label} is incompatible with this Hermes install. Update Hermes and restart your gateway.${suffix}`, exitCode);
    case 4:
      return new HermesGatewayUnavailableError('profile_mismatch', `Hermes refused access to ${label}: the profile does not match the running gateway or you are not authorized for it.${suffix}`, exitCode);
    case 5:
      return new HermesGatewayUnavailableError('gateway_not_running', `Happier asked Hermes to start the gateway for ${label}, but it was not ready in time or failed to start.${startSuffix} Run "hermes gateway run" to see why, or check the gateway log (logs/gateway-stdio.log in the Hermes home), then try again.`, exitCode);
    case 6:
      return new HermesGatewayUnavailableError('draining', `The Hermes gateway for ${label} is restarting or updating. Wait for it to finish, then try again.${suffix}`, exitCode);
    case 7:
      return new HermesGatewayUnavailableError('inaccessible', `The Hermes gateway for ${label} is not accessible to this user (another account, an elevated process, or a conflicting supervisor owns it).${suffix}`, exitCode);
    default:
      return new HermesGatewayUnavailableError('invalid_invocation', `"hermes gateway attach" failed for ${label} with exit code ${exitCode ?? 'unknown'}.${suffix}`, exitCode);
  }
}

function parseAttachment(verdict: Record<string, unknown>): HermesGatewayAttachment | null {
  const url = asString(verdict.url);
  const ticket = asString(verdict.ticket);
  const endpoint = asRecord(verdict.endpoint);
  const profileId = asString(endpoint?.profile_id);
  if (!url || !ticket || !endpoint || !profileId) return null;

  const protocol = asString(verdict.protocol) ?? 'hermes-gateway-v1';
  const protocols = Array.isArray(verdict.protocols) && verdict.protocols.every((p) => typeof p === 'string')
    ? verdict.protocols as string[]
    : [protocol, `hermes-gateway-ticket.${ticket}`];
  const codeSha = asString(endpoint.code_sha);
  const clientCodeSha = asString(verdict.client_code_sha);
  return {
    url,
    ticket,
    protocol,
    protocols,
    profileId,
    instanceId: asString(endpoint.instance_id),
    runtimeProtocol: typeof endpoint.runtime_protocol === 'number' ? endpoint.runtime_protocol : null,
    capabilities: Array.isArray(endpoint.capabilities) ? endpoint.capabilities.filter((c): c is string => typeof c === 'string') : [],
    codeSha,
    clientCodeSha,
    codeDrift: codeSha !== null && clientCodeSha !== null && codeSha !== clientCodeSha,
  };
}

/**
 * `--start` makes the attach child the launcher of a long-lived shared gateway that inherits its env, and
 * a gateway the user starts by hand has no Happier variables. Case-insensitive for Windows env names.
 */
function withoutHappierEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([key]) => !/^(happier|happy)_/i.test(key)));
}

/** Which Happier flow asked: the new-session model picker, or a running session (re)connecting. */
export type HermesAttachFlow = 'picker' | 'session';

export async function attachHermesGateway(params: Readonly<{
  flow: HermesAttachFlow;
  launch: Readonly<{ command: string; args: readonly string[] }>;
  /** Hermes profile name for `-p`; omitted means Hermes' active profile. */
  profile?: string | null;
  env: NodeJS.ProcessEnv;
  run: HermesCommandRunner;
  signal?: AbortSignal;
  /** Total time this attach may take; omitted for a session (Hermes' own start default applies). */
  budgetMs?: number;
}>): Promise<HermesGatewayAttachment> {
  const { startTimeoutSeconds, killBudgetMs } = resolveHermesAttachBudget(params.budgetMs);
  const args = [...params.launch.args, ...buildHermesAttachArgs(params.profile, startTimeoutSeconds)];
  const startedAt = Date.now();

  let result: HermesCommandResult;
  try {
    result = await params.run({ command: params.launch.command, args, env: withoutHappierEnv(params.env), signal: params.signal, timeoutMs: killBudgetMs });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new HermesGatewayUnavailableError('launch_failed', `Could not run the Hermes CLI (${reason}). Install Hermes or set HAPPIER_HERMES_PATH.`);
  }

  const verdict = parseJsonObject(result.stdout);
  if (result.exitCode !== 0) throw failureForExitCode(result.exitCode, params.profile, verdict);

  const attachment = verdict ? parseAttachment(verdict) : null;
  if (!attachment) {
    throw new HermesGatewayUnavailableError('malformed_output', 'The Hermes CLI returned an unrecognized "gateway attach --json" result. Update Hermes and try again.');
  }
  // Hermes' verdict does not say whether this call started the gateway or found it running, so the line
  // reports only the attach and its duration. Never log the ticket, url, profile home or provider urls.
  logger.infoFile('[hermes] gateway attach succeeded', {
    flow: params.flow,
    profile: params.profile ?? 'active',
    durationMs: Date.now() - startedAt,
    instanceId: attachment.instanceId,
  });
  return attachment;
}
