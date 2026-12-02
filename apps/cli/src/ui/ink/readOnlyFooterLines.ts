/**
 * Shared footer copy for read-only terminal displays.
 *
 * These displays intentionally do not accept prompts from stdin; users should
 * interact via the Happier app/web until an interactive terminal mode exists for
 * the provider.
 */

/**
 * One-line orientation for a runner that started without a TTY (`| cat`, `nohup`,
 * `docker exec` without `-t`). Same wording family as the read-only footer: the session keeps
 * running and is steered from the Happier app/web.
 */
export function buildHeadlessRunNoticeLine(providerName: string): string {
  const name = providerName.trim().length > 0 ? providerName.trim() : 'this provider';
  return `${name} session is running headless (no TTY attached). Use the Happier app/web to send prompts.`;
}

export function buildReadOnlyFooterLines(providerName: string): string[] {
  const name = providerName.trim().length > 0 ? providerName.trim() : 'this provider';
  return [
    "Logs only — you can’t send prompts from this terminal.",
    `Use the Happier app/web (interactive terminal mode isn’t supported for ${name}).`,
  ];
}
