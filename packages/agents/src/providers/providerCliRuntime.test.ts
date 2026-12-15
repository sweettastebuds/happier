import { describe, expect, it } from 'vitest';

import { AGENT_IDS } from '../types.js';
import type { AgentId } from '../types.js';
import {
  getProviderCliBinaryNames,
  getProviderCliRuntimeSpec,
  PROVIDER_CLI_RUNTIME_SPECS,
  resolveProviderCliLatestVersionSource,
  resolveProviderCliNpmPackageName,
} from './providerCliRuntime.js';
import { getProviderCliManualInstallSummaryLines, isProviderCliInstallManaged } from './providerCliInstallGuidance.js';

const cursorAgentId = 'cursor' as AgentId;

describe('PROVIDER_CLI_RUNTIME_SPECS', () => {
  it('marks backend CLIs as system-first by default', () => {
    expect(getProviderCliRuntimeSpec('codex').sourcePreferenceDefault).toBe('system-first');
    expect(getProviderCliRuntimeSpec('gemini').sourcePreferenceDefault).toBe('system-first');
    expect(getProviderCliRuntimeSpec('claude').sourcePreferenceDefault).toBe('system-first');
  });

  it('declares managed binary sources for binary-backed CLIs', () => {
    expect(getProviderCliRuntimeSpec('codex')).toMatchObject({
      sourcePreferenceDefault: 'system-first',
      managedInstall: {
        kind: 'github_release_binary',
        binaryName: 'codex',
        githubRepo: 'openai/codex',
        assetNameByPlatform: {
          win32: {
            arm64: 'codex-package-aarch64-pc-windows-msvc.tar.gz',
            x64: 'codex-package-x86_64-pc-windows-msvc.tar.gz',
          },
        },
        archiveExtractionLimits: {
          maxFileBytes: 384 * 1024 * 1024,
          maxExpandedBytes: 512 * 1024 * 1024,
        },
      },
    });

    const managedInstall = getProviderCliRuntimeSpec('codex').managedInstall;
    expect(managedInstall?.kind).toBe('github_release_binary');
    if (managedInstall?.kind !== 'github_release_binary') return;
    const archiveExtractionLimits = managedInstall.archiveExtractionLimits;
    expect(archiveExtractionLimits).toBeDefined();
    if (!archiveExtractionLimits) return;

    // Digest-verified rust-v0.163.0 Windows x64 package: SHA-256
    // 901028b285614a9974f431f9d9f6534b3e5ed8d62eba4ba64f4762c00f040522.
    expect(archiveExtractionLimits.maxFileBytes).toBeGreaterThanOrEqual(341_270_320);
    expect(archiveExtractionLimits.maxExpandedBytes).toBeGreaterThanOrEqual(465_689_987);
  });

  it('declares managed package sources for package-backed CLIs', () => {
    expect(getProviderCliRuntimeSpec('opencode')).toMatchObject({
      binaryName: 'opencode',
      alternativeBinaryNames: ['opencode2'],
      managedInstall: {
        kind: 'managed_package',
        packageName: '@opencode/cli',
        binaryName: 'opencode',
        allowBuild: true,
      },
    });
    expect(getProviderCliRuntimeSpec('gemini')).toMatchObject({
      managedInstall: {
        kind: 'managed_package',
        packageName: '@google/gemini-cli',
        binaryName: 'gemini',
      },
    });
    expect(getProviderCliRuntimeSpec('qwen')).toMatchObject({
      managedInstall: {
        kind: 'managed_package',
        packageName: '@qwen-code/qwen-code',
        binaryName: 'qwen',
      },
    });
  });

  it('keeps vendor-recipe providers without managed installation metadata', () => {
    expect(getProviderCliRuntimeSpec('claude')).toMatchObject({
      title: 'Claude Code CLI',
      managedInstall: null,
      manualInstallKind: 'vendor_recipe',
      manualInstallRecipes: {
        darwin: [expect.objectContaining({ cmd: 'bash' })],
      },
      acceptsJavaScriptFileOverride: true,
      installGuideUrl: 'https://code.claude.com/docs/en/setup',
    });
    expect(getProviderCliRuntimeSpec('qwen')).toMatchObject({
      managedInstall: {
        kind: 'managed_package',
        packageName: '@qwen-code/qwen-code',
        binaryName: 'qwen',
      },
      manualInstallKind: 'command',
      manualInstallRecipes: null,
    });
  });

  it('keeps upstream manual install hints on the runtime catalog for vendor-recipe providers', () => {
    expect(JSON.stringify(getProviderCliRuntimeSpec('claude'))).toContain('claude.ai/install.sh');
    expect(JSON.stringify(getProviderCliRuntimeSpec('kimi'))).toContain('code.kimi.com/kimi-code/install.sh');
  });

  it('keeps provider-specific setup guide links on the runtime catalog when they differ from general docs', () => {
    expect(getProviderCliRuntimeSpec('claude').installGuideUrl).toBe('https://code.claude.com/docs/en/setup');
    expect(getProviderCliRuntimeSpec('opencode').installGuideUrl).toBe('https://dev.opencode.ai/v2/docs/');
    expect(getProviderCliRuntimeSpec('kimi').installGuideUrl).toContain('moonshotai.github.io/kimi-code');
    expect(getProviderCliRuntimeSpec('qwen').installGuideUrl).toBe('https://qwenlm.github.io/qwen-code-docs/');
    expect(getProviderCliRuntimeSpec('pi').installGuideUrl).toBe('https://github.com/badlogic/pi-mono');
    expect(getProviderCliRuntimeSpec('codex').installGuideUrl).toBeNull();
    expect(getProviderCliRuntimeSpec('devin').installGuideUrl).toBe('https://docs.devin.ai/work-with-devin/devin-cli');
  });

  it('declares Devin as a system-first vendor-installed CLI', () => {
    expect(getProviderCliRuntimeSpec('devin')).toMatchObject({
      id: 'devin',
      title: 'Devin CLI',
      binaryName: 'devin',
      knownCommandCandidates: [{ kind: 'homeBinDir', relativeDir: '.local/bin' }],
      sourcePreferenceDefault: 'system-first',
      managedInstall: null,
      manualInstallKind: 'command',
    });
  });

  it('declares FX and Droid as system-first vendor-recipe CLIs', () => {
    expect(getProviderCliRuntimeSpec('fx')).toMatchObject({
      binaryName: 'fx', managedInstall: null, manualInstallKind: 'vendor_recipe',
    });
    expect(JSON.stringify(getProviderCliRuntimeSpec('fx').manualInstallRecipes)).toContain('fx.sh/setup.sh');
    expect(getProviderCliRuntimeSpec('droid')).toMatchObject({
      binaryName: 'droid', managedInstall: null, manualInstallKind: 'vendor_recipe',
    });
    expect(JSON.stringify(getProviderCliRuntimeSpec('droid').manualInstallRecipes)).toContain('app.factory.ai/cli');
  });

  it('declares CodeBuddy Code as a system-first CLI Happier can install from its npm package', () => {
    expect(getProviderCliRuntimeSpec('codebuddy')).toMatchObject({
      id: 'codebuddy',
      binaryName: 'codebuddy',
      sourcePreferenceDefault: 'system-first',
      managedInstall: { kind: 'managed_package', packageName: '@tencent-ai/codebuddy-code', binaryName: 'codebuddy' },
      manualInstallKind: 'command',
    });
  });

  /**
   * Factory's published Windows installer (`https://app.factory.ai/cli/windows`, observed
   * 2026-09-12 at CLI 0.218.1) resolves x64 / x64-baseline / arm64 from one script and copies
   * `droid.exe` into `%USERPROFILE%\bin`, which it then appends to the user PATH.
   */
  it('installs and detects the official Windows Droid CLI binary', () => {
    const droid = getProviderCliRuntimeSpec('droid');
    expect(droid.manualInstallRecipes?.win32).toEqual([
      {
        cmd: 'powershell.exe',
        args: [
          '-NoProfile',
          '-ExecutionPolicy',
          'Bypass',
          '-Command',
          'Invoke-RestMethod https://app.factory.ai/cli/windows | Invoke-Expression',
        ],
      },
    ]);
    expect(droid.knownCommandCandidates).toContainEqual({ kind: 'homePath', relativePath: 'bin/droid.exe' });
  });

  it('captures ordered provider CLI fallback candidates on the runtime catalog', () => {
    expect(getProviderCliRuntimeSpec('claude').knownCommandCandidates).toEqual([
      { kind: 'homeBinDir', relativeDir: '.local/bin' },
      { kind: 'homeVersionedDir', relativeDir: '.local/share/claude/versions' },
      { kind: 'homePath', relativePath: '.claude/local/cli.js' },
      { kind: 'absolutePath', path: '/opt/homebrew/bin/claude' },
      { kind: 'absolutePath', path: '/usr/local/bin/claude' },
      { kind: 'absolutePath', path: '/home/linuxbrew/.linuxbrew/bin/claude' },
      { kind: 'homePath', relativePath: '.bun/bin/claude' },
      { kind: 'homePath', relativePath: 'AppData/Local/Claude/claude.exe' },
      { kind: 'homeVersionedDir', relativeDir: 'AppData/Local/Claude/versions' },
      { kind: 'homePath', relativePath: '.claude/claude.exe' },
      { kind: 'homeVersionedDir', relativeDir: '.claude/versions' },
      { kind: 'homePath', relativePath: '.local/bin/claude.exe' },
    ]);
    expect(getProviderCliRuntimeSpec('kimi').knownCommandCandidates).toEqual([
      { kind: 'homeBinDir', relativeDir: '.local/bin' },
    ]);
    expect(getProviderCliRuntimeSpec('opencode').knownCommandCandidates).toEqual([
      { kind: 'homeBinDir', relativeDir: '.opencode/bin' },
      { kind: 'homeBinDir', relativeDir: '.local/bin' },
      { kind: 'homePath', relativePath: 'AppData/Roaming/npm/opencode.cmd' },
    ]);
    expect(getProviderCliRuntimeSpec('codex').knownCommandCandidates).toBeNull();
    expect(getProviderCliRuntimeSpec('grok').knownCommandCandidates).toEqual([
      { kind: 'homeBinDir', relativeDir: '.grok/bin' },
      { kind: 'homePath', relativePath: '.grok/bin/grok.exe' },
      { kind: 'homeBinDir', relativeDir: '.local/bin' },
      { kind: 'absolutePath', path: '/opt/homebrew/bin/grok' },
      { kind: 'absolutePath', path: '/usr/local/bin/grok' },
    ]);
  });

  it('keeps Grok on the official vendor-install contract without an agent binary fallback', () => {
    expect(getProviderCliRuntimeSpec('grok')).toMatchObject({
      title: 'Grok Build CLI',
      binaryName: 'grok',
      sourcePreferenceDefault: 'system-first',
      managedInstall: null,
      manualInstallKind: 'vendor_recipe',
      acceptsJavaScriptFileOverride: false,
      installGuideUrl: 'https://x.ai/cli',
    });
    expect(getProviderCliRuntimeSpec('grok').alternativeBinaryNames).toBeUndefined();
    expect(JSON.stringify(getProviderCliRuntimeSpec('grok').manualInstallRecipes)).toContain('x.ai/cli/install.sh');
    expect(JSON.stringify(getProviderCliRuntimeSpec('grok').manualInstallRecipes)).toContain('x.ai/cli/install.ps1');
  });

  it('declares Cursor as a system-first CLI with identity-checked fallback candidates', () => {
    expect(getProviderCliRuntimeSpec(cursorAgentId)).toMatchObject({
      id: 'cursor',
      title: 'Cursor Agent CLI',
      binaryName: 'cursor-agent',
      sourcePreferenceDefault: 'system-first',
      managedInstall: null,
      manualInstallKind: 'vendor_recipe',
      acceptsJavaScriptFileOverride: false,
      installGuideUrl: 'https://cursor.com/docs/cli/installation',
      docsUrl: 'https://cursor.com/docs/cli',
      alternativeBinaryIdentityProbe: {
        args: ['about', '--format', 'json'],
        timeoutMs: 2000,
        stdoutJsonStringField: 'cliVersion',
      },
      knownCommandCandidates: [
        { kind: 'homeBinDir', relativeDir: '.local/bin' },
        { kind: 'homeVersionedDir', relativeDir: '.local/share/cursor-agent/versions' },
        { kind: 'homePath', relativePath: 'AppData/Local/Programs/cursor-agent/cursor-agent.exe' },
      ],
      alternativeBinaryNames: ['agent'],
    });
  });

  it('uses directly spawnable Windows PowerShell executables for every vendor recipe', () => {
    for (const providerId of AGENT_IDS) {
      for (const command of getProviderCliRuntimeSpec(providerId).manualInstallRecipes?.win32 ?? []) {
        if (command.args.includes('-Command')) {
          expect(command.cmd, providerId).toBe('powershell.exe');
        }
      }
    }
  });

  it('uses the official native Windows Cursor installer and preserves copyable PowerShell guidance', () => {
    const command = getProviderCliRuntimeSpec(cursorAgentId).manualInstallRecipes?.win32?.[0];
    expect(command?.args.at(-1)).toBe("irm 'https://cursor.com/install?win32=true' | iex");
    expect(getProviderCliManualInstallSummaryLines(cursorAgentId)).toContain(
      "  Windows (PowerShell): irm 'https://cursor.com/install?win32=true' | iex",
    );
  });

  it('filters Cursor fallback binary aliases when the fallback env var is disabled', () => {
    expect(getProviderCliBinaryNames(cursorAgentId, {
      HAPPIER_CURSOR_AGENT_FALLBACK_ENABLED: '0',
    })).toEqual(['cursor-agent']);
    expect(getProviderCliBinaryNames(cursorAgentId, {
      HAPPIER_CURSOR_AGENT_FALLBACK_ENABLED: '1',
    })).toEqual(['cursor-agent', 'agent']);
  });

  it('does not keep a system npm install recipe for OpenCode', () => {
    expect(getProviderCliRuntimeSpec('opencode')).toMatchObject({
      managedInstall: {
        kind: 'managed_package',
        packageName: '@opencode/cli',
        binaryName: 'opencode',
        allowBuild: true,
      },
      manualInstallKind: 'command',
      manualInstallRecipes: null,
    });
  });

  it('does not keep legacy manual install recipes for managed-install providers', () => {
    expect(getProviderCliRuntimeSpec('codex').manualInstallRecipes).toBeNull();
    expect(getProviderCliRuntimeSpec('gemini').manualInstallRecipes).toBeNull();
    expect(getProviderCliRuntimeSpec('auggie').manualInstallRecipes).toBeNull();
    expect(getProviderCliRuntimeSpec('kilo').manualInstallRecipes).toBeNull();
    expect(getProviderCliRuntimeSpec('opencode').manualInstallRecipes).toBeNull();
    expect(getProviderCliRuntimeSpec('pi').manualInstallRecipes).toBeNull();
    expect(getProviderCliRuntimeSpec('copilot').manualInstallRecipes).toBeNull();
    expect(getProviderCliRuntimeSpec('qwen').manualInstallRecipes).toBeNull();
  });

  /**
   * Hermes and OMP ship official self-contained installers, and both are non-interactive-safe
   * under a daemon's redirected stdio:
   * - `install.sh --non-interactive` skips the setup/gateway stages (`run_stage` marks them
   *   "needs user input") and gates the only `sudo -v </dev/tty` behind the same flag;
   * - `install.ps1 -NonInteractive` skips the same two stages and has no `Read-Host` anywhere,
   *   but `irm | iex` cannot bind a switch, so the recipe builds the scriptblock explicitly;
   * - the omp.sh installers have no prompt on the install path at all (the only `Read-Host` in
   *   `install.ps1` sits on the `-Uninstall`/`-Purge` path and guards on `IsInputRedirected`).
   * Verified against hermes-agent.nousresearch.com/install.sh + install.ps1 and
   * omp.sh/install + install.ps1 fetched 2026-12-02. Hermes re-verified 2026-12-15: `--skip-browser`
   * / `--skip-computer-use` (`-SkipBrowser` / `-SkipComputerUse`) skip the ~230 MB Chromium and
   * cua-driver downloads (optional agent tools, `pm install --without`); without them the install
   * overran the 180 s vendor-recipe budget. The gateway is Python-only and needs neither.
   */
  it('installs Hermes through its official vendor installer on every supported platform', () => {
    const hermesRecipe = {
      cmd: 'bash',
      args: ['-lc', 'curl -fsSL https://hermes-agent.nousresearch.com/install.sh | bash -s -- --non-interactive --skip-browser --skip-computer-use'],
    };
    expect(getProviderCliRuntimeSpec('hermes')).toMatchObject({
      binaryName: 'hermes',
      sourcePreferenceDefault: 'system-first',
      managedInstall: null,
      manualInstallKind: 'vendor_recipe',
    });
    expect(getProviderCliRuntimeSpec('hermes').manualInstallRecipes?.darwin).toEqual([hermesRecipe]);
    expect(getProviderCliRuntimeSpec('hermes').manualInstallRecipes?.linux).toEqual([hermesRecipe]);
    expect(getProviderCliRuntimeSpec('hermes').manualInstallRecipes?.win32).toEqual([{
      cmd: 'powershell.exe',
      args: [
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        '& ([scriptblock]::Create((irm https://hermes-agent.nousresearch.com/install.ps1))) -NonInteractive -SkipBrowser -SkipComputerUse',
      ],
    }]);
  });

  /**
   * `hermes update` is the vendor's own updater, but it also restarts the running Hermes gateway
   * fleet (`hermes_cli/update_cmd_fleet.py`: "Gateway fleet restart + post-update verification
   * for `hermes update`"; `--no-gateway-restart` only defers it). Happier only ever attaches to a
   * gateway the user runs, so it must not trigger that restart; Hermes updates stay vendor-guided.
   */
  it('leaves Hermes updates to the vendor because its updater restarts the gateway fleet', () => {
    expect(getProviderCliRuntimeSpec('hermes').nativeUpdate ?? null).toBeNull();
  });

  it('installs OMP through its official installer and finds the vendor install locations', () => {
    const ompRecipe = { cmd: 'bash', args: ['-lc', 'curl -fsSL https://omp.sh/install | bash'] };
    expect(getProviderCliRuntimeSpec('omp')).toMatchObject({
      binaryName: 'omp',
      sourcePreferenceDefault: 'system-first',
      managedInstall: null,
      manualInstallKind: 'vendor_recipe',
    });
    expect(getProviderCliRuntimeSpec('omp').manualInstallRecipes?.darwin).toEqual([ompRecipe]);
    expect(getProviderCliRuntimeSpec('omp').manualInstallRecipes?.linux).toEqual([ompRecipe]);
    expect(getProviderCliRuntimeSpec('omp').manualInstallRecipes?.win32).toEqual([{
      cmd: 'powershell.exe',
      args: [
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        'irm https://omp.sh/install.ps1 | iex',
      ],
    }]);
    // install.sh installs $HOME/.local/bin/omp and install.ps1 installs
    // %LOCALAPPDATA%\omp\omp.exe; a bun global install stays bun-owned.
    expect(getProviderCliRuntimeSpec('omp').knownCommandCandidates).toEqual([
      { kind: 'homeBinDir', relativeDir: '.bun/bin' },
      { kind: 'homeBinDir', relativeDir: '.local/bin' },
      { kind: 'homePath', relativePath: 'AppData/Local/omp/omp.exe' },
    ]);
    // Verified on a real vendor-script install in a fresh Linux container with redirected
    // stdin: `omp update --force` verified the sha256 and replaced ~/.local/bin/omp (exit 0).
    expect(getProviderCliRuntimeSpec('omp').nativeUpdate).toEqual({
      args: ['update'],
      installPaths: ['.local/bin/omp', 'AppData/Local/omp/omp.exe'],
    });
  });

  it('covers every built-in provider', () => {
    expect(Object.keys(PROVIDER_CLI_RUNTIME_SPECS).sort()).toEqual([...AGENT_IDS].sort());
  });

  it('derives the latest-version source from the managed install owner before the npm package fact', () => {
    expect(resolveProviderCliLatestVersionSource(getProviderCliRuntimeSpec('codex'))).toEqual({
      kind: 'github_release',
      githubRepo: 'openai/codex',
    });
    expect(resolveProviderCliLatestVersionSource(getProviderCliRuntimeSpec('opencode'))).toEqual({
      kind: 'npm',
      packageName: '@opencode/cli',
    });
    expect(resolveProviderCliLatestVersionSource(getProviderCliRuntimeSpec('claude'))).toEqual({
      kind: 'npm',
      packageName: '@anthropic-ai/claude-code',
    });
    expect(resolveProviderCliLatestVersionSource(getProviderCliRuntimeSpec('kiro'))).toBeNull();
  });

  it('names the npm package used to prove package-manager installs', () => {
    expect(resolveProviderCliNpmPackageName(getProviderCliRuntimeSpec('codex'))).toBe('@openai/codex');
    expect(resolveProviderCliNpmPackageName(getProviderCliRuntimeSpec('gemini'))).toBe('@google/gemini-cli');
    expect(resolveProviderCliNpmPackageName(getProviderCliRuntimeSpec('cursor'))).toBeNull();
  });
});

describe('isProviderCliInstallManaged', () => {
  it('is true for managed installs and recipe-only providers, false when Happier has no install path', () => {
    expect(isProviderCliInstallManaged('codex')).toBe(true);
    expect(getProviderCliRuntimeSpec('claude').managedInstall).toBeNull();
    expect(isProviderCliInstallManaged('claude')).toBe(true);
    // Hermes and OMP are recipe-only (vendor installers): managed even without a managed install.
    expect(getProviderCliRuntimeSpec('hermes').managedInstall).toBeNull();
    expect(isProviderCliInstallManaged('hermes')).toBe(true);
    expect(isProviderCliInstallManaged('omp')).toBe(true);
    expect(isProviderCliInstallManaged('kiro')).toBe(false);
  });
});
