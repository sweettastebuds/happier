/**
 * Single owner of the daemon install-refusal error-code classification.
 *
 * The per-provider installability probe (`useCapabilityInstallability`), the bulk setup queue's
 * response branch (`useProviderCliInstallQueue`) and the install row's error alert
 * (`ProviderCliInstallItem`) all classify refusal codes through this predicate, so no surface keeps
 * its own copy of the code set. A refusal means the machine answered that installing this CLI is not
 * something Happier does here; the surfaces render it with the shared `cliInstaller.notManaged` copy
 * and the provider's install guide rather than as a failure. Whether Happier manages an install at
 * all is a separate, spec-driven question owned by `isProviderCliInstallManaged` in @happier-dev/agents.
 */

const PROVIDER_INSTALL_REFUSAL_CODES: ReadonlySet<string> = new Set<string>([
    'install-not-available',
    'unsupported-method',
    'unsupported-platform',
]);

export function isProviderInstallRefusalCode(code: string | null | undefined): boolean {
    return typeof code === 'string' && PROVIDER_INSTALL_REFUSAL_CODES.has(code);
}
