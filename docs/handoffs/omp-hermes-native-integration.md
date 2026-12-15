# Handoff: native OMP and Hermes agents (live validation)

> **Fork-only: keep this PR on the sweettastebuds fork; do not open or propose an upstream PR until the owner finishes several hours of real-use validation.**

Branch `claude/affectionate-tesla-ax4z2v`. PR sweettastebuds/happier#1 is open as a draft; its base is the fork's `dev`, which equals upstream happier-dev/happier `dev` at `b48d051b` after merge commit `20c97fd2`. Earlier commits: `38b8ef23` (integrations) and `5b0da2e4` (review fixes). Nothing is staged by this document.

Notes on the PR:
- The website no longer lists Hermes as upcoming (removed in `00d95064`): `availability.test.ts` requires upcoming agents to exist in the v0.3 line, and Hermes does not yet.
- Release Contracts CI fails on the base branch too (`npm_e2e_smoke` cli2), so that failure is not caused by this branch.

Third-party source the code was written against: Oh My Pi (OMP) commit `f6d0dd7` (npm `@oh-my-pi/pi-coding-agent` 18.17.0) and Hermes commit `6b21d0564de0` (PyPI `hermes-agent` 0.19.0).

## 1. Status at a glance

Done (implemented, unit-tested against fakes, typechecked):
- Two new agent ids, `omp` and `hermes`, in the shared catalog, CLI backends, UI registry, docs.
- OMP runs through the existing `PiRpcBackend` via a flavor seam; Hermes runs through a new WebSocket gateway backend.
- Hermes profile picker chip in the new-session flow; profile persisted and reused on resume.
- Review fixes applied: OMP `max` thinking passes through the runtime, Hermes model switch refusals surface, Hermes undeliverable approve/clarify answers surface.

NOT verified: **nothing has run against a real `omp` or `hermes` binary.** The capture lane was blocked by the sandbox (execution of downloaded third-party code was denied). Every wire frame in tests and code is reconstructed from the third-party source at the commits above, not recorded. Also not run: lint, Windows/macOS, rendered UI (browser/device), `apps/website` cross-tree data test (environmental failure).

Treat the first live session as the point where reconstructed assumptions get falsified.

## 2. Decisions (approved contract) and where implemented

1. OMP is native `omp --mode rpc-ui`, own agent id `omp`, reuses `PiRpcBackend` through a flavor seam (no fork), not ACP.
   - `apps/cli/src/backends/pi/rpc/piRpcFlavor.ts`, `apps/cli/src/backends/pi/rpc/PiRpcBackend.ts`, `apps/cli/src/backends/pi/acp/backend.ts` (`buildOmpRpcArgs`, `createOmpRpcBackend`), `apps/cli/src/backends/omp/**`.
2. Hermes uses the canonical WebSocket gateway (`hermes-gateway-v1`, obtained via `hermes -p <profile> gateway attach --json`), not ACP, not legacy stdio `tui_gateway`.
   - `apps/cli/src/backends/hermes/gateway/{attach,HermesGatewayClient,HermesGatewayBackend,eventMapping}.ts`.
3. Hermes profile is chosen at session start, persisted, reused on resume; no in-session switching.
   - `apps/cli/src/backends/hermes/gateway/hermesProfile.ts`, `apps/ui/sources/agents/providers/hermes/{profile,uiBehavior,HermesProfileChip}.ts(x)`.
4. SUPERSEDED by owner approval on 2026-12-15 (was: Happier only attaches to a gateway the user already runs). Now: when Happier needs a gateway and none is running, it asks Hermes to start one via `hermes [-p X] gateway attach --json --start --timeout <s>`, for both the model picker and sessions (new, resumed, reconnect). It still never uses `--recover`, `gateway run`, `gateway stop` or restart; a test asserts the args. Sessions use Hermes' 60 s default start deadline; the picker passes its remaining probe budget minus the 8 s command allowance (half the budget when smaller). The runner kill budget is Hermes' deadline plus 8 s for sessions and the whole remaining budget for the picker.
   - `apps/cli/src/backends/hermes/gateway/attach.ts`, `attach.test.ts`. Live verification of the start path is still pending.
5. OMP approvals arrive as `select` frames whose last option is `Deny` (no bridge extension). Mode mapping: default -> `always-ask`, safe-yolo -> `write`, yolo -> `yolo`.
   - `apps/cli/src/backends/pi/rpc/piExtensionUiRequest.ts` (`parsePiToolApprovalSelect`, `buildPiToolApprovalResponse`), `apps/cli/src/backends/pi/acp/backend.ts` (`buildOmpApprovalModeForPermissionMode`).
   - Also: read-only, plan and unknown modes map to `always-ask`; acceptEdits -> `write`; bypassPermissions -> `yolo`. A mode change restarts the child.

## 3. Architecture map

| Area | Files |
| --- | --- |
| Shared catalog | `packages/agents/src/{types,manifest,auth,localCli,models,sessionModes}.ts`, `providers/providerCliRuntime.ts` (omp: `~/.bun/bin`; hermes: `~/.local/bin`, `AppData/Local/hermes/bin`), `providers/omp/{thinking,index}.ts`, `providers/hermes/index.ts` (`HERMES_PROFILE_ENV`) |
| Pi flavor seam | `apps/cli/src/backends/pi/rpc/piRpcFlavor.ts` (commands RPC, resume flag, scrubbed env, ask opt-in, select approvals, model catalog source), `PiRpcBackend.ts`, `piExtensionUiRequest.ts` (adds `ask` method + approval select parsing), `rpc/types.ts`, `pi/models/piModelCatalog.ts` (thinking scale `'pi' \| 'omp'`) |
| OMP backend | `apps/cli/src/backends/omp/{index,runOmp}.ts`, `acp/runtime.ts`, `cli/{command,capability,detect,checklists}.ts`, `cli/auth/ompCliAuthSpec.ts`, `executionRuns/executionRunBackendFactory.ts` |
| Hermes backend | `apps/cli/src/backends/hermes/{index,runHermes}.ts`, `gateway/{attach,runHermesCommand,HermesGatewayClient,HermesGatewayBackend,eventMapping,hermesProfile,createHermesBackend,createHermesRuntime}.ts`, `cli/{command,detect,capability,profileList,checklists}.ts`, `cli/auth/hermesCliAuthSpec.ts` |
| Registration | `apps/cli/src/backends/catalog.ts` (both), `apps/cli/src/agent/executionRuns/registry/executionRunBackendRegistry.ts` (omp only; hermes has no execution-run support) |
| Metadata | `apps/cli/src/api/types.ts`: `ompSessionId`, `hermesSessionId`, `hermesProfileId`, `hermesProfileName` |
| UI | `apps/ui/sources/agents/providers/{omp,hermes}/**`, `agents/registry/{registryCore,registryUi,registryUiBehavior,providerLogoSvgXml}.ts`, `agents/providers/registry/providerSettingsRegistry.ts`, new-session hooks `components/sessions/new/hooks/useNewSessionAgentInputExtraActionChips.tsx` and `useNewSessionAgentInputPresentation.tsx`, translations `agentInput.hermesProfileChip.*` in 11 locales |
| Docs/website | `apps/docs/content/docs/agents/{omp,hermes}.mdx`, `meta.json`, `index.mdx`, `capabilities.mdx`, `docs/agents-catalog.md`, `apps/website/src/data/agents.ts` |

Env hygiene for OMP: the child never inherits `PI_CODING_AGENT_DIR`, `PI_CODING_AGENT_SESSION_DIR`, `PI_CONFIG_DIR`, `PI_PROFILE`, `OMP_PROFILE` (case-insensitive scrub, at construct and at spawn). Flavor `pi` scrubs nothing and is unchanged.

OMP launch args: `--mode rpc-ui --approval-mode <mode> [--thinking <level>] [--resume <id>]`, no `--tools`. After every spawn Happier writes `set_ask_dialog` to stdin; commands list uses `get_available_commands`; model catalog uses `get_available_models` (no injected extension).

### Hermes profile flow (UI to resume)

1. New-session UI: the Hermes chip popover fetches `cli.hermes` capability with `params.includeProfiles: true` (CLI side: `cli/capability.ts`, `cli/profileList.ts` parsing `hermes profile list` table output). Choice lives in the agent option state; none chosen = no env (Hermes' active profile).
2. Spawn: UI `buildSpawnEnvironmentVariables` (`apps/ui/sources/agents/providers/hermes/profile.ts`) sets env `HAPPIER_HERMES_PROFILE=<-p name>` (constant `providers.hermes.HERMES_PROFILE_ENV`).
3. CLI: `resolveHermesProfileBinding` (`gateway/hermesProfile.ts`) reads recorded metadata first, else the env (validated by `assertValidHermesProfileName`). Attach runs `hermes -p <name> gateway attach --json`.
4. Persist: on bind, runtime publishes metadata `hermesProfileId` (Hermes `endpoint.profile_id`, which is the profile HOME PATH, not the `-p` name) and `hermesProfileName` (the `-p` name; from the requested name, else snapshot `profile_name`, ignored if `custom`).
5. Resume: recorded metadata wins and the env is ignored; attach uses `-p hermesProfileName` and requires attach `profile_id === hermesProfileId`, otherwise a `profile_mismatch` error and no `session.resume` is sent. Session id metadata: `hermesSessionId`.

## 4. Validation already run

All via the repo executor from the repo root (`./apps/stack/bin/hstack-exec -- <cmd>`, required by `AGENTS.md`).

```bash
./apps/stack/bin/hstack-exec -- yarn workspace @happier-dev/agents typecheck
./apps/stack/bin/hstack-exec -- yarn workspace @happier-dev/protocol typecheck
./apps/stack/bin/hstack-exec -- yarn workspace @happier-dev/cli typecheck
./apps/stack/bin/hstack-exec -- yarn workspace @happier-dev/app typecheck
./apps/stack/bin/hstack-exec -- yarn workspace @happier-dev/cli exec vitest run src/backends/hermes src/backends/pi src/backends/omp src/backends/catalog
```

Results (reported by the lanes unless noted):
- Typechecks agents, protocol, cli, app: exit 0 (after `5b0da2e4`).
- CLI focused set above: 69 files / 628 tests pass (post-fix; independently re-run by the orchestrator before committing `5b0da2e4`).
- Wider earlier runs at `38b8ef23`: protocol 303 files / 2371 tests; ui (`sources/agents sources/components/sessions/new sources/text`) 163 files / 1151; agents 49 files / 475.
- Docs `yarn test` 42 pass (sweep lane); `apps/website` typecheck OK.

Known failures and gaps:
- `apps/cli/src/agent/localControl/createAttachedTerminalSupervisor.hosted.test.ts`: 2 tests fail (`descriptor_retry`, `descriptor_heartbeat`, "promise resolved true instead of rejecting"). They reproduce in isolation. No lane touched that file or directory, so they are probably pre-existing, but this is **not proven**. First live-session task: classify on the base commit in a separate worktree (the shared checkout must keep its branch):

```bash
git worktree add ../happier-base d06c9f6b
cd ../happier-base && yarn
./apps/stack/bin/hstack-exec -- yarn workspace @happier-dev/cli exec vitest run src/agent/localControl/createAttachedTerminalSupervisor.hosted.test.ts
```

  Same 2 failures on base = pre-existing, unrelated. Failing only on the branch = regression to investigate.
- `apps/website` vitest `src/data`: 2 environmental failures (sibling released/unreleased trees not found), so the new `hermes` "upcoming" entry cross-check did not run.
- Not run: lint, `apps/server`, `packages/tests`, full UI suite, Windows, macOS, rendered UI, live binaries.
- RED evidence is partial: OMP tests were written after implementation (RED shown afterwards by setting the omp flavor equal to pi: 6 of 9 failed); Hermes RED was "module not found" for new modules; fix-lane tests had real RED.

## 5. Live test plan (dev machine)

### 5.1 Setup

```bash
# OMP (runs on Bun; binary normally lands in ~/.bun/bin)
bun add -g @oh-my-pi/pi-coding-agent     # or follow https://github.com/can1357/oh-my-pi (brew also works if offered)
omp --version                            # expect omp/18.17.0 or newer
omp                                      # run once interactively and sign in / set a model provider key

# Hermes (follow https://github.com/NousResearch/hermes-agent for the installer)
hermes --version                         # source read was 0.19.0
hermes setup                             # or configure a model provider key per its docs
hermes profile list                      # note the exact output; the UI parses this table
hermes profile create second             # a second profile "B" (check `hermes profile --help` if flags differ)
hermes gateway --help                    # Happier asks Hermes to start a gateway on demand (attach --start); this lists the manual commands
```

For the gateway-running scenarios you may start your own gateway for the profile under test (command per Hermes docs). For the "no gateway" case, stop it and let Happier ask Hermes to start one (scenario 5.3.1).

Run Happier from this checkout (per `CONTRIBUTING.md`, repo-local mode, wrapper in `apps/stack`):

```bash
git switch claude/affectionate-tesla-ax4z2v   # in your own clone, not the shared agent checkout
yarn && yarn build
yarn cli:activate        # puts hstack/happier on PATH from this checkout
yarn auth login          # once
yarn tui                 # dev stack (server + UI + daemon) with logs; or `yarn dev`
yarn logs -- --component=daemon --lines 200 --no-follow   # daemon logs when a spawn misbehaves
```

Terminal entry points: `happier omp` and `happier hermes` (also startable from the UI new-session screen). Docs for the stack: `apps/docs/content/docs/self-hosting/repo-local.mdx`.

### 5.2 OMP scenarios

For each, note actual frames from the daemon/session logs.

1. Start: `happier omp` or UI new session with agent Oh My Pi. Expect session ready, model list populated (from `get_available_models`), slash commands listed (`get_available_commands`).
2. Stream: send a prompt; expect streamed text, tool cards, a completed turn.
3. Approvals (default = `--approval-mode always-ask`): ask it to write a file and run a shell command. Expect an approval card titled from "Allow tool: <name>". Approve once: tool runs. Deny: tool refused, turn continues. Approve-for-session (if offered): later calls of that tool skip the prompt. Confirm the label strings OMP actually emits match what is parsed (`Approve`, `Approve Once`, `Approve <subject> for this session`, `Deny`).
4. Modes: switch to safe-yolo (writes auto-approved, exec asks) and yolo (nothing asks). Confirm the child restarts and the session continues.
5. Ask tool: prompt that triggers OMP's ask tool; expect a structured question UI (from `ask`/non-approval `select`) and the answer reaching OMP.
6. Thinking: set levels low..xhigh and `max` from the UI picker (for omp the catalog offers distinct XHigh and Max options, `apps/cli/src/backends/pi/models/piModelCatalog.ts:61`; pi keeps a single "Max" that maps to `xhigh`). Confirm `set_thinking_level` carries `max` (not folded to `xhigh`) and `get_state` echoes it.
7. Model switch: change model mid-session; confirm `set_model` applied and the UI reflects OMP's state.
8. Slash commands: run one from the list.
9. Abort and steer: abort a running turn; send a steering message mid-turn.
10. Resume: end the session, resume from Happier. Argv should contain `--resume <ompSessionId>`. Verify OMP resolves the bare id and `get_state.sessionId` matches (finding 6.1).
11. Env isolation: with `PI_CODING_AGENT_DIR=/tmp/pi-dir` exported in the daemon environment, start an omp session; confirm (for example via `/proc/<pid>/environ` or `ps eww`) the omp child has none of the five scrubbed vars, and that Pi sessions still receive theirs. Confirm omp state lands in OMP's own dir, not Pi's.

### 5.3 Hermes scenarios

1. No gateway running: start a Hermes session and open the model picker. Expect Happier to run `hermes [-p X] gateway attach --json --start --timeout 60` (picker: a shorter `--timeout` inside its budget), Hermes to start a detached gateway (log: `<HERMES_HOME>/logs/gateway-stdio.log`), and the session to start and the model list to populate. Also check that the gateway survives the end of the Happier session, and that a start that cannot finish in time gives the exit-5 message ("Happier asked Hermes to start the gateway ... not ready in time"). NOT YET VERIFIED LIVE.
2. Gateway running: session starts, streaming text and reasoning appear, tool activity shown, usage updates.
3. Approval: trigger a tool needing approval; expect once / session / deny choices only from those Hermes offers; the tool proceeds or is refused accordingly. Check an undeliverable answer is shown (stop the gateway between prompt and answer).
4. Clarify: trigger a clarifying question (single and multi-select); answer reaches Hermes (multi = JSON array string).
5. Interrupt and steer: interrupt a running turn (`session.interrupt`); steer mid-turn (`session.steer`).
6. Model switch: change model; confirm applied. Provoke `confirmation_required` (a model change Hermes gates): expect a visible error and NO model change in the UI; `deferred` should read as "applies next turn".
7. Usage/compact: verify token usage events; `/compact` via compaction.
8. Profiles: open the chip popover; expect "Active profile" plus the profiles from `hermes profile list` (fresh fetch each open, up to 10 s). Start a gateway for profile B, choose B, start a session; confirm spawn env `HAPPIER_HERMES_PROFILE=B`, attach with `-p B`, and metadata `hermesProfileName`/`hermesProfileId` (profile home path) recorded. Resume it: attach uses `-p B`, `profile_id` matches; with B's gateway down it fails with a clear error and never falls back to the active profile. Also check `-p default` is accepted if the picker offers it.
9. Gateway restart mid-session: restart your gateway; the next prompt should reattach and `session.resume`. A turn running during the drop is expected to fail locally (known gap 6.3).
10. `code_sha` drift: run a gateway older/newer than the installed `hermes` source (or edit and reinstall without restarting the gateway); expect the "restart your Hermes gateway" message, not a crash.

### 5.4 Record real frames and replace reconstructed fixtures

Reconstructed frames live in:
- OMP: `apps/cli/src/backends/pi/rpc/PiRpcBackend.omp.test.ts` (fake JSONL child).
- Hermes: `apps/cli/src/backends/hermes/gateway/fakeHermesGateway.testkit.ts`, with `HermesGatewayClient.test.ts`, `HermesGatewayBackend.test.ts`, `eventMapping.test.ts`, `attach.test.ts`, `cli/profileList.test.ts` (table sample).

Capture, then replace with provenance-pinned recordings (record the omp/hermes version and commit alongside):

```bash
# OMP: raw rpc-ui stdin/stdout, in a sandboxed HOME
HOME=$(mktemp -d) omp --mode rpc-ui --approval-mode always-ask 2>&1 | tee omp-rpc-ui.jsonl
# then send JSONL commands by hand: {"type":"get_state"} {"type":"get_available_commands"} {"type":"set_ask_dialog","enabled":true} {"type":"prompt","message":"hi"}
# Hermes
hermes -p <profile> gateway attach --json | tee attach.json      # ticket/endpoint; do not commit the ticket
hermes profile list | tee profile-list.txt
```

For the WebSocket, connect with the ticket from `attach.json` using any ws client and log both directions. Redact tickets, keys and home paths before committing. Also check `HERMES` gateway `ready`/`client.capabilities`/`runtime.describe` replies against `HermesGatewayClient.ts`.

## 6. Open findings and deferred items

Resolved by the post-review fix lanes (do not re-open without new evidence):
- OMP: approvals use a per-call identity; omp is always answered with its once label (never its tool-wide `for this session` label), and Happier's allowlist owns session scope per exact command. Edits, writes and truncated (`[…Nch elided…]`) commands are once-only, and a literal command ending in `:*` is never recorded as a prefix grant (`makeSessionGrantIdentifier`).
- OMP: cancel frames are handled; the `Allow tool:` prefix is parsed; repeated `ask` prompts are deduplicated and their size clamped.
- Hermes: the client no longer advertises `client.capabilities {server_requests}` and never answers server-to-client requests (Hermes settles on the first response, so answering pre-empted the user's own TUI/Desktop on sudo/secret prompts).
- Hermes: an approval with an empty command, a command Hermes redacted (secret or hidden-character markers, `HERMES_REDACTED_COMMAND_RE`), or an `edit`, is once-only (`sessionGrantUnavailable`), and Hermes is only ever answered `once` or `deny` (never `session`/`always`); Happier's allowlist owns session scope.
- Hermes: profile names are validated with Hermes' own `^[a-z0-9][a-z0-9_-]{0,63}$`; the profile-list parser derives its id pattern from the same constant.
- Hermes: `runHermesCommand` has an 8 s time budget and kills the child on timeout or abort; the profile chip shows an error instead of loading forever when the capability request rejects.
- Hermes permission modes: the UI offers only `default` and `yolo` (`permissions.supportedModes`). Happier answers the prompts Hermes raises (governed by Hermes `approvals.mode`) but cannot sandbox or block actions Hermes does not ask about, so `read-only` and `safe-yolo` are not offered.
- Residual (unvalidated on Windows): `runHermesCommand` timeout only SIGTERMs the direct child (cli-common `runCommandCapture`); a Windows `.cmd`/venv shim grandchild may survive.

Things the live run is most likely to break (assumptions from source only):
1. OMP resume by bare id: `apps/cli/src/backends/pi/rpc/PiRpcBackend.ts` `resolveSessionFileForSessionId` only searches env-derived pi dirs, which are scrubbed for omp, so omp never passes a session file; it relies on OMP resolving `--resume <id>` (it may switch cwd or prompt if the project dir is missing). Fix if it fails: publish `get_state.sessionFile` and pass it to `--resume`. (Deferred in `5b0da2e4`.)
2. OMP approvals are text-only: the permission handler is keyed by the `select` request id with `toolName` parsed from "Allow tool: X" and input `{prompt}`; no structured tool args, no link to the tool event. A non-tool `select` ending in "Deny" during a turn would be misread as an approval (accepted trade-off of decision 5).
3. Hermes reconnect is on demand only (next prompt); no `events.since` replay; a turn running during a drop is failed locally though Hermes continues; a session already running at resume is not re-presented as in flight. Slash commands: none published except `/compact`; no images, no reasoning config, no queue controls.
4. RESOLVED: OMP protocol v2 is negotiated after the `ready` frame (`PiRpcBackend.handleRpcReadyFrame`; `rpc_chunk` reassembly in `pi/rpc/piRpcFrameReassembler.ts`, flavor flag `rpcProtocolV2`, omp only; contract: oh-my-pi `modes/rpc/rpc-frame.ts` @ 6dd75fd). Against an omp without v2, frames over 1 MiB are still shrunk/replaced by OMP and the transport-limit error is logged with `warnFile`.
4b. RESOLVED: OMP model discovery no longer starts a session: `backends/omp/preflight/ompPreflightModelsProbeAdapter.ts` (registered in `backends/omp/index.ts`) runs a one-shot `omp --mode rpc --no-session` child and calls `PiRpcBackend.discoverModels`. This fixed "An unknown error occurred" in the model picker and the "RPC response exceeded the transport limit" failure on a ~9.85 MB / 35-provider catalog. Not yet verified against a real omp binary.
5. read-only and plan modes map to `always-ask` and are not enforced read-only (OMP has no stricter mode); documented in `apps/docs/content/docs/agents/omp.mdx`.
6. OMP `max` thinking: runtime now passes `max` through (fixed in `5b0da2e4`), but `HAPPIER_OMP_THINKING_LEVEL` still has no UI producer (`packages/agents/src/providers/omp/thinking.ts`; dormant-consumer concern from review). Decide: add a UI producer or delete the env path.
7. Hermes profile list is parsed from human table output (`apps/cli/src/backends/hermes/cli/profileList.ts`; Hermes has no `--json` for it). Brittle to format changes and Windows console glyphs; failure shows an error row. Display names with parentheses can yield a wrong id (invalid ids are dropped, never passed to `-p`).
8. Windows: candidate `AppData/Local/hermes/bin` in `packages/agents/src/providers/providerCliRuntime.ts` is home-relative, not `%LOCALAPPDATA%` (all providers share this style; rejected as a per-provider fix). `.exe` resolution and spawn via `resolveWindowsCommandInvocation` unvalidated on Windows/macOS.
9. Hermes: `gateway.ready` `session_authority` is ignored (absent means loud RPC errors); `approved_execpolicy_amendment`/`for_session` are answered `once` (Happier remembers them); `yolo` is not passed to Hermes (approvals always go through Happier's handler); `session.create` source tries `tui` then `cli` from `runtime.describe`. Early `session.info`/`notice` events before the snapshot id is adopted are dropped (review finding rejected: create id is unknowable pre-response).
10. Unverified live specifics: OMP approval title and labels, `get_available_models` shape (`data.models[]`), `get_state` fields; `message.complete` admission id, `session.info` revision/generation, approval `edit` shape, `model.options` strings vs `session.mutate` model payload.
11. Cosmetic: error strings in `PiRpcBackend` still say "Pi ..." for omp; compaction provider label and connected-service runtime-auth classification say `pi` for omp; `omp/index.ts` uses a cast to inject `flavor`; `PiRpcFlavor.id` and `agentId` are redundant; `PI_CONFIG_FILES` is not scrubbed (negligible). Direct sessions and transcript import are not done for omp; hermes has no execution-run registration.
12. Docs and website: `omp.mdx` and `hermes.mdx` still say "ships in the next Happier version" (appropriate until release). `apps/website/src/data/agents.ts`: `ohMyPi` and `hermes` are `upcoming` (only `shipped|upcoming` exist). Logos are neutral monograms. Hermes docs do not mention the `HAPPIER_HERMES_PROFILE` env var.
13. UI chip not seen rendered; profile chosen is validated only at attach time; selecting a different machine after choosing keeps the choice (a profile absent there fails at attach with a clear error).
14. Compatibility: `packages/protocol` unchanged (`AGENT_PROVIDER_IDS_V1` is a direct-sessions subset); no wire enum changed, so mixed-version behavior was not exercised. Metadata gained optional fields only.

## 7. Suggested next steps, in order

1. Classify the 2 `createAttachedTerminalSupervisor.hosted` failures on `d06c9f6b` (section 4).
2. Run section 5 live; capture frames; fix whatever the reconstruction got wrong at the canonical owner (`PiRpcBackend`/flavor, `HermesGatewayBackend`/`eventMapping`), test-first.
3. Replace reconstructed fixtures with recorded, version-pinned ones (5.4).
4. Resolve findings 6.1 and 6.6; decide on 6.2.
5. Run the repo gates before any PR (per `AGENTS.md`): package typechecks (agents, protocol, cli, app, plus docs/website), relevant vitest slices through `./apps/stack/bin/hstack-exec --`, lint if the repo has a lane, Windows/macOS smoke for CLI spawn paths if available, and a `happier-review` pass (`.agents/skills/happier-review`) at the integration boundary. Check whether the 0.2 to 0.3 port skill (`.agents/skills/happier-port-0-2-to-0-3`) applies to this branch's line.
6. Squash or reword the WIP checkpoint `38b8ef23` (its subject says "WIP checkpoint") before opening a PR; none exists yet. Delete this handoff file before merging.

## 8. Live validation 1 (PR owner, deployed branch)

Setup: from-zero deployment of `4c64063` — relay server + web UI built from this branch's `Dockerfile` (`relay-server-local-source`), Caddy TLS front, fresh server DB, fresh dev box with the branch CLI/daemon (`0.2.21`), no prior Hermes/OMP state.

Passed:
- `happier setup --relay <url>` → web pairing → `✓ Signed in`, machine registered, daemon connects and keeps alive.
- Settings → Agents installs via the daemon: claude 2.1.332 (vendor_recipe), opencode 2.4.2 and pi 1.6.1 (managed_package), with complete provider-installs logs.
- Hermes 0.19.0 installed via `uv tool install hermes-agent` is discovered from `~/.local/bin`; `happier hermes` spawns, the session socket reaches `online`, no wire errors. (0.19.0 is the version the wire frames were reconstructed against.)
- Not yet exercised live: OMP sessions, approvals, resume, profile picker.

Three findings, all fixed:

1. Agents settings install for Hermes showed "Install failed". Hermes has no install recipe, so the daemon returns `install-not-available` before any provider-installs log exists. The bulk install flow (`ProviderSetupFlow` / `useProviderCliInstallQueue`) ignored that concept. Now providers without any install path (`isProviderCliInstallManaged`, `packages/agents`) are not selectable, show "Happier does not manage the X CLI" with the install guide URL, and the daemon's `install-not-available` refusal maps to the same state. Refused real installs now write a `[capabilities] Provider CLI install refused` daemon log line (`apps/cli/src/rpc/handlers/capabilities.ts`).
2. Hermes docs lacked an install path. `hermes.mdx` now documents the uv install and states users must run their own gateway.
3. `happier hermes` without a TTY printed nothing. Root cause was the shared ACP runner (`runStandardAcpProvider`), so pi/omp and the other ACP agents were affected too. A user-started session now prints the logs-only line and session id to stdout. It keeps running (it hosts the session for the app/web), rather than exiting; daemon-started sessions stay silent.

### Hermes one-click install timeout

The `vendor_recipe` (`packages/agents/src/providers/providerCliRuntime.ts`) ran the official installer with `--non-interactive` only. On a Linux dev container it also downloaded Chromium (198 MiB) and cua-driver (29 MiB) and then built the TUI and web UI, and hit the 180 s per-command budget (`packages/cli-common/src/providers/installCommandTimeout.ts`) during "Building the web UI". The recipe now adds `--skip-browser --skip-computer-use` (`-SkipBrowser -SkipComputerUse` on Windows), documented in install.sh `--help` and install.ps1 (they map to `pm install --without agent-browser/cua-driver`). The gateway is Python and does not use either tool. The web UI build is not separable by any installer flag and remains. The installer is re-run safe (staged `.hermes-clone-*` clone, unusable checkouts moved aside), so a retry after a timeout does not need extra cleanup. Verified live by the PR owner: the one-click install now finishes on the dev container that previously timed out.

## 9. Open: Hermes model list still empty live (continue on the user's machine)

Status: after `ff56cb5dd` (Hermes preflight model probe, `apps/cli/src/backends/hermes/preflight/hermesPreflightModelsProbeAdapter.ts`, shared mapping `gateway/modelCatalog.ts`) the PR owner reports the Hermes model picker still shows "An unknown error occurred" and only the current model (`qwen4-35b-a3b`). Hermes is configured with a custom OpenAI-compatible provider (llama-swap `/v1/models`). Not yet diagnosed; this needs the user's machine (gateway + daemon), which a cloud session could not reach.

Diagnose in this order:
1. Confirm the running daemon is built from `ff56cb5dd` or later and was restarted after the rebuild (`happier --version`, `happier daemon stop` / `happier daemon start`).
2. Daemon log: `grep -nE "\[hermes\]|model discovery|model\.options|probeModels|\[capabilities\]" "$(happier daemon logs)" | tail -80`. Look for `[hermes] model discovery failed` (preflight) or `[hermes] model.options unavailable` (in-session). Neither present → the probe never ran (stale daemon, or the UI path does not reach the hermes adapter — trace `useNewSessionPreflightModelsState` → `discoverMachineModels` → capability `cli.hermes` `probeModels` → `probeAgentModelsBestEffort` in `apps/cli/src/capabilities/probes/agentModelsProbe.ts`).
3. Hermes's raw answer, exactly as Happier asks it (no session, read-only):
   ```bash
   hermes gateway attach --json > /tmp/hermes-attach.json && node -e '
   const a = JSON.parse(require("fs").readFileSync("/tmp/hermes-attach.json","utf8"));
   const ws = new WebSocket(a.url, ["hermes-gateway-v1", "hermes-gateway-ticket." + a.ticket]);
   ws.onopen = () => ws.send(JSON.stringify({jsonrpc:"2.0", id:1, method:"model.options", params:{}}));
   ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id === 1) { console.log(JSON.stringify(m, null, 2)); ws.close(); } };
   ws.onerror = (e) => { console.error("ws error", e.message ?? e); process.exit(1); };
   setTimeout(() => { console.error("timeout"); process.exit(1); }, 15000);
   '
   ```
   Compare each provider row (`slug`, `authenticated`, `models`) with `readHermesModelCatalog` in `gateway/modelCatalog.ts`. Suspects: the custom provider reported `authenticated: false` (rows are skipped), a `models` shape the mapper does not accept, the request needing params (e.g. `include_unconfigured`, `refresh`), or gateway drift since Hermes 0.19.0 / `6b21d0564de0`.
4. Hermes side: `~/.hermes/logs/` if step 3 errors.

Fix at the owner (`modelCatalog.ts` / the preflight adapter), RED→GREEN with a fixture built from the real `model.options` reply (redact URLs and keys), then live-check the picker. Optional follow-up: the picker's generic "An unknown error occurred" comes from a boolean `refreshError`; carrying the real reason would touch probe, protocol, cache and UI types.

### 9.1 Diagnosis (2026-12-15)

Not a mapper bug. The devbox container used for the live run had its own Hermes home and no running gateway, so `hermes gateway attach --json` exited 5, the probe returned null, and `model.options` was never sent; the picker's generic error and the current-model-only list follow from that. Happier then only attached and never started a gateway (decision 4), which is why this was reversed (see decision 4).

The mapper was checked against a real reply: a `model.options` answer captured from the host's Hermes v1.0.0 gateway (12 providers, 318 models, one user-defined `forge` provider) maps to all 318 models. It is now the regression fixture `apps/cli/src/backends/hermes/gateway/__fixtures__/model-options.hermes-1.0.0.json` (provider URL host and a usage-account fingerprint redacted, and the user-defined provider reduced to four generic model names, so the fixture has 314 models), asserted in `preflight/hermesPreflightModelsProbeAdapter.test.ts`. That test passes without any fix; it is not RED evidence. Briefly inverting the `authenticated` filter in `modelCatalog.ts` makes it fail, so it can fail.

Live check of the new `--start` path: done on 2026-12-15 in an isolated Linux container stack with Hermes v1.0.4 and a fake OpenAI-compatible provider. With no gateway running, the picker listed all four models in about 11 s, and a cold session start replied in 14.2 s. Not covered: a real custom provider, Windows, macOS.

### 9.2 Follow-ups (2026-12-15)

- **Idle exit.** A gateway Hermes starts on request runs with `--idle-exit`: it ends after `gateway.unmanaged_idle_exit_seconds` (default 600) with no attached client, configured messaging platform, or scheduled or running work. Installed services and a hand-run `hermes gateway run` do not.
- **Gateway service option.** The Hermes provider settings show Hermes's own gateway service (`gateway service-status --json`) and can install it after an explicit confirmation. An installed service is never touched, and a failed or unsupported read shows as unknown. No real install has been run; it is covered by tests with a faked Hermes process and by reading the Hermes source.
- **Happier tools.** Hermes and OMP use the `shell_bridge` delivery (experimental). Hermes's manifest entry sets `shellBridgeContextEnv: 'full'` because the gateway's shell has no `HAPPIER_*` variables. When delivery is `unsupported`, the shared prompt no longer names Happier tools. Hermes resolves to `unsupported` on Windows and when `terminal.backend` is non-local or unreadable; the read adds about 1.7 s to a session start (measured in the same container). Live check in the isolated stack (Linux, default permission mode, a fake model that runs the command quoted in its prompt): Hermes and OMP each renamed a real session with no approval request. The Hermes gateway's shell had no Happier variables and the server was not the default one, so the inlined context was exercised. An altered command (`... && echo`) raised an approval for OMP; Hermes ran it without asking Happier, because Hermes's own approval mode decides which commands raise a request.
- **Message order.** Hermes user messages were stored after the reply because `HermesGatewayBackend` gave the ACP runtime no submission evidence, so the Pending message was confirmed only when the turn ended. `sendPromptWithEvidence` now reports acceptance at Hermes's `prompt.submit` receipt.
- **OMP installed through Bun.** Such an `omp` has a `#!/usr/bin/env bun` shebang, but `providerCliPathRequiresJavaScriptRuntime` sent it to Node, which crashed on `bun:` imports before the first turn. Only `node` shebangs use Happier's JavaScript runtime now; a `bun` script runs through its own shebang, so `bun` must be on the daemon's `PATH`.
- **Claude signed out.** The model picker shows a sign-in message instead of "An unknown error occurred" when no Claude login exists (`refreshErrorReason: 'not_signed_in'`, optional, next to `refreshError`). macOS keeps the generic error, because an unreadable Keychain can't be told apart from a missing login. The new text is covered by component tests, not a live UI run.
- **Logging.** Successful attaches and model discoveries each write one line that is on by default (flow, profile, duration, instance id or model count).

Env note: the gateway Hermes starts inherits the env of the attach command, and Hermes strips only its own variables, so `attachHermesGateway` (`attach.ts`, the single owner) now removes every `HAPPIER_*`/`HAPPY_*` key (case-insensitive) from the env it hands the runner, without mutating the caller's object; the launch command is resolved beforehand, so `hermes` needs none of them at run time. Teardown: Happier only closes its WebSocket and SIGTERMs the direct `hermes attach` child; Hermes spawns the gateway in its own session (`start_new_session=True`), so a Happier session ending does not kill it. Unverified: a gateway started while Happier's daemon runs under systemd may be stopped together with that unit (cgroup), unless Hermes's own service is installed (`hermes gateway install`).
