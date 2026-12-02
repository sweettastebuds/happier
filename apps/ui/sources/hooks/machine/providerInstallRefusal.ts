/**
 * Single owner of the "Happier does not manage this CLI here" install refusal.
 *
 * Both install surfaces classify through this module: the per-provider installability probe
 * (`useCapabilityInstallability`, which disables the Install row) and the bulk setup queue
 * (`useProviderCliInstallQueue`, which ends the item as not-installable). A refusal is the machine
 * answering that installing this CLI is not something Happier does here — a terminal answer that is
 * neither an install failure nor worth retrying — so no surface may classify these codes on its own.
 */

const PROVIDER_INSTALL_REFUSAL_CODES: ReadonlySet<string> = new Set<string>([
    'install-not-available',
    'unsupported-method',
    'unsupported-platform',
]);

/** Shared copy for a refusal, so the surfaces cannot drift apart in wording. */
export const PROVIDER_INSTALL_NOT_MANAGED_MESSAGE_KEY = 'settingsProviders.cliInstaller.installNotManaged';

export function isProviderInstallRefusalCode(code: string | null | undefined): boolean {
    return typeof code === 'string' && PROVIDER_INSTALL_REFUSAL_CODES.has(code);
}
