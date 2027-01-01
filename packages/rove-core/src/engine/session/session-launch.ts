import { AsyncLocalStorage } from "node:async_hooks"
import { existsSync, readFileSync } from "node:fs"
import { worktreeInitMarkerPath } from "@sma1lboy/rove-core/env.ts"
import { remoteKeyForRepo } from "@sma1lboy/rove-core/exec/resolve.ts"
import { INSTALLER_PATH_LINE } from "@sma1lboy/rove-core/lib/node/process/installer-dirs.ts"
import { quoteShellArg, quoteShellArgv } from "@sma1lboy/rove-core/lib/pure/shell-command.ts"
import { isRemoteWorkspace, remoteBinDir } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import { canonicalize } from "@sma1lboy/rove-core/orchestrator/worktree/paths.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { AutomationEnvPolicy } from "@sma1lboy/rove-daemon/daemon/automations/automation-env.ts"
import { sharedDocsDir } from "@sma1lboy/rove-daemon/daemon/docs/project-docs.ts"
import { toPosixPath } from "@sma1lboy/rove-daemon/daemon/infra/platform-shell.js"
import { ENGINE_STOP_CODES } from "@sma1lboy/rove-daemon/daemon/pty/pty-exit-store.ts"
import { SHELL_SESSION_MARK } from "@sma1lboy/rove-daemon/daemon/pty/pty-shell-session.ts"
import type { TaskRepoView } from "@sma1lboy/rove-daemon/task-tree.ts"
import { quietGitLine } from "../../lib/node/process/apple-git.ts"
import { readFieldNotes } from "../../state/issues/field-notes.ts"
import { type PromptDeliveryIntent, resolveEngineLaunchInit } from "../../state/repos/repo-init.ts"
import { protocolSpec, sessionProtocol } from "../core/engine-presets.ts"
import { exposedRepos, multiRepoNote, repoEnv } from "../core/multi-repo-launch.ts"
import { roveCliShimExport } from "../core/rove-cli-shim.ts"
import { tmuxShimEnabled, tmuxShimExports } from "../core/tmux-shim-env.ts"
import { withWorktreeProtocol } from "../core/worktree-protocol.ts"
import { launchesEngineItself, wrappedLaunchPrefix } from "../core/wrapped-launch-trust.ts"
import { isRoveFolder } from "../headless/kept-mode.ts"
import { NESTED_ENGINE_ENV_RESET } from "../hooks/hook-events.ts"
import { prepareEngineProfileEnv } from "../routing/profiles.ts"
import { type FirstPrompt, firstPromptImages } from "./first-prompt.ts"

function permissionBypassRange(
  argv: readonly string[],
  bypass: { argv(argv: readonly string[]): readonly string[] },
): { readonly at: number; readonly count: number } | null {
  const tokens = bypass.argv([])
  for (let count = tokens.length; count > 0; count--) {
    const prefix = tokens.slice(0, count)
    const at = argv.findIndex((_, i) => prefix.every((token, j) => argv[i + j] === token))
    if (at >= 0) return { at, count }
  }
  return null
}

function aliasDisablesVars(commandWord: string, flags: readonly string[], vars: readonly string[]): string {
  const matches = flags.map((flag) => `${quoteShellArg(flag)}|${quoteShellArg(flag)}=*`).join("|")
  return [
    "if (",
    `  __rove_alias_line=$(alias ${quoteShellArg(commandWord)} 2>/dev/null) || __rove_alias_line=''`,
    "  __rove_alias_hit=0",
    '  if [ -n "$__rove_alias_line" ]; then',
    '    if [ -n "${ZSH_VERSION:-}" ]; then',
    "      eval 'set -- ${=__rove_alias_line}'",
    "    else",
    "      set -- $__rove_alias_line",
    "    fi",
    '    for __rove_alias_word in "$@"; do',
    "      case $__rove_alias_word in \\'*|\\\"*) __rove_alias_word=${__rove_alias_word#?} ;; esac",
    "      case $__rove_alias_word in *\\'|*\\\") __rove_alias_word=${__rove_alias_word%?} ;; esac",
    `      case $__rove_alias_word in ${matches}) __rove_alias_hit=1 ;; esac`,
    "    done",
    "  fi",
    '  [ "$__rove_alias_hit" = 1 ]',
    "); then",
    ...vars.map((name) => `  ${name}=''`),
    "fi",
  ].join("\n")
}

export const SIGINT_GUARD = "trap ':' INT; "
const SIGINT_UNGUARD = `[ -n "$__rove_shell_session" ] && trap - INT`

export function initMarkerSaysFinished(markerPath: string): boolean {
  try {
    return readFileSync(markerPath, "utf8").trim().length > 0
  } catch {
    return false
  }
}

export function repoInitRunning(worktreePath: string): boolean {
  return existsSync(`${worktreeInitMarkerPath(worktreePath)}.lock`)
}

export const ENGINE_EXIT_BANNER = /Engine exited \(code (\d+)\)/

export function keepAlive(command: string): string {
  const banner = "\\n  ⚠ Engine exited (code %s). The lines above say why; this tab is now a shell.\\n\\n"
  const stopped = "\\n  Engine exited (code %s). It was stopped from outside; it did not fail on its own.\\n\\n"
  const note =
    "\\n\\033[2m  Engine ended. This tab is a shell in the same folder now; run the engine again to continue.\\033[0m\\n\\n"
  const suspended = `[ "$__rc" -gt 128 ] && case "$(kill -l "$__rc" 2>/dev/null)" in TSTP|STOP|TTIN|TTOU) true;; *) false;; esac`
  return `${command}; __rc=$?; if ${suspended}; then :; elif case "$__rc" in ${ENGINE_STOP_CODES.join("|")}) true;; *) false;; esac; then printf '${stopped}' "$__rc"; elif [ "$__rc" -ne 0 ]; then printf '${banner}' "$__rc"; else printf '${note}'; fi; [ -n "$__rove_shell_session" ] || exec "\${SHELL:-/bin/sh}"`
}

export interface EngineInitLaunch {
  readonly initScript?: string
  readonly markerPath?: string
  readonly timeoutSeconds?: number
  readonly platform?: NodeJS.Platform
}

export const REPO_INIT_TIMEOUT_SECONDS = 120
export const REPO_INIT_TIMEOUT_MIN_SECONDS = 5
export const REPO_INIT_TIMEOUT_MAX_SECONDS = 3600

export function resolveRepoInitTimeoutSeconds(raw?: string | number | null): number {
  const n = typeof raw === "number" ? raw : raw == null ? Number.NaN : Number.parseInt(raw, 10)
  if (!Number.isFinite(n)) return REPO_INIT_TIMEOUT_SECONDS
  return Math.max(REPO_INIT_TIMEOUT_MIN_SECONDS, Math.min(REPO_INIT_TIMEOUT_MAX_SECONDS, Math.round(n)))
}

function boundedInitGroup(script: string, timeoutSeconds: number): string {
  const seconds = String(timeoutSeconds)
  const progress = "Setting up the repository. The agent will start when setup finishes."
  const timeoutBanner = "\\n  ⚠ Repo init script timed out after %ss and was killed; continuing to the engine.\\n\\n"
  const failBanner = "\\n  ⚠ Repo init script failed (code %s); continuing to the engine.\\n\\n"
  return [
    `__rove_init_pre="\${TMPDIR:-/tmp}/rove-init-pre.$$"`,
    `__rove_init_to="\${TMPDIR:-/tmp}/rove-init-timeout.$$"`,
    `rm -f "$__rove_init_env" "$__rove_init_pre" "$__rove_init_to" 2>/dev/null`,
    "(",
    `export -p > "$__rove_init_pre" 2>/dev/null`,
    script,
    "__rove_init_ec=$?",
    "umask 077",
    `[ -s "$__rove_init_pre" ] && export -p 2>/dev/null | grep -vxF -f "$__rove_init_pre" > "$__rove_init_env" 2>/dev/null`,
    "exit $__rove_init_ec",
    ") </dev/null &",
    "__rove_init_pid=$!",
    "(",
    "trap 'while kill -KILL $! 2>/dev/null; do wait $! 2>/dev/null; done; exit' TERM",
    `__rove_init_sleep() { sleep "$1" 2>/dev/null & wait $! 2>/dev/null; }`,
    "if __rove_init_sleep 0.35; then",
    `printf '\\n  ${progress}\\n'`,
    `__rove_init_sleep ${timeoutSeconds - 0.35}`,
    `else __rove_init_sleep ${seconds}; fi`,
    `: > "$__rove_init_to"; kill -TERM "$__rove_init_pid" 2>/dev/null; __rove_init_sleep 2; kill -KILL "$__rove_init_pid" 2>/dev/null ) &`,
    "__rove_init_wd=$!",
    `wait "$__rove_init_pid" 2>/dev/null; __rove_init_rc=$?`,
    `kill "$__rove_init_wd" 2>/dev/null; wait "$__rove_init_wd" 2>/dev/null`,
    `if [ -f "$__rove_init_to" ]; then __rove_init_rc=124; printf '${timeoutBanner}' '${seconds}'; rm -f "$__rove_init_env" 2>/dev/null;`,
    `elif [ "$__rove_init_rc" -ne 0 ]; then printf '${failBanner}' "$__rove_init_rc"; rm -f "$__rove_init_env" 2>/dev/null; fi`,
    `rm -f "$__rove_init_pre" "$__rove_init_to" 2>/dev/null`,
  ].join("\n")
}

function markerDirOf(path: string): string {
  const index = path.lastIndexOf("/")
  return index <= 0 ? "." : path.slice(0, index)
}

export function engineLaunchLine(engineCommand: string, init?: EngineInitLaunch): string {
  const tail = keepAlive(engineCommand)
  const script = init?.initScript?.trim()
  if (!script) return tail
  const group = boundedInitGroup(script, resolveRepoInitTimeoutSeconds(init?.timeoutSeconds))
  const restore = `[ -f "$__rove_init_env" ] && . "$__rove_init_env" 2>/dev/null`
  const markerPath = init?.markerPath && toPosixPath(init.markerPath, init.platform)
  if (!markerPath) {
    const tmpEnv = `__rove_init_env="\${TMPDIR:-/tmp}/rove-init-env.$$"`
    return (
      SIGINT_GUARD + [tmpEnv, group, restore, `rm -f "$__rove_init_env" 2>/dev/null`, SIGINT_UNGUARD, tail].join("\n")
    )
  }
  const marker = quoteShellArg(markerPath)
  const markerDir = quoteShellArg(markerDirOf(markerPath))
  const lock = quoteShellArg(`${markerPath}.lock`)
  const waitSeconds = String(resolveRepoInitTimeoutSeconds(init?.timeoutSeconds) + 5)
  return (
    SIGINT_GUARD +
    [
      `__rove_init_env=${quoteShellArg(`${markerPath}.env`)}`,
      `if [ ! -f ${marker} ] || [ "$(cat ${marker} 2>/dev/null)" != "0" ]; then`,
      `mkdir -p ${markerDir} 2>/dev/null`,
      `if (set -C; : > ${lock}) 2>/dev/null; then`,
      `rm -f ${marker} 2>/dev/null`,
      group,
      `printf '%s' "$__rove_init_rc" > ${marker}`,
      `rm -f ${lock} 2>/dev/null`,
      "else",
      "__rove_init_w=0",
      `while [ -f ${lock} ] && [ "$__rove_init_w" -lt ${waitSeconds} ]; do`,
      "sleep 1",
      `[ "$__rove_init_w" -eq 0 ] && [ -f ${lock} ] && printf '  Waiting for repository setup before starting the agent.\\n'`,
      "__rove_init_w=$((__rove_init_w+1))",
      "done",
      `rm -f ${lock} 2>/dev/null`,
      "fi",
      "fi",
      restore,
      SIGINT_UNGUARD,
      tail,
    ].join("\n")
  )
}

export interface EngineSessionLaunchTask {
  readonly id: string
  readonly kind?: "task" | "dir"
  readonly vendor?: VendorId
  readonly profile?: string
  readonly repo?: string
  readonly repos?: readonly TaskRepoView[]
}

export interface EngineSessionProtocolGates {
  readonly status?: () => boolean
  readonly notes?: () => boolean
  readonly dispatcher?: () => boolean
}

export interface EngineSessionLaunchInput {
  readonly task: EngineSessionLaunchTask
  readonly worktreePath: string
  readonly shell: string
  readonly argv: readonly string[]
  readonly promptIntent: PromptDeliveryIntent
  readonly initTimeoutSeconds?: number
  readonly protocolGates?: EngineSessionProtocolGates
  readonly readNotes?: (repoRoot: string) => readonly { text: string; author: string }[]
  readonly tabId?: string
  readonly isRemoteWorkspace?: (dir: string) => boolean
  readonly firstMessageDelivery?: "argv" | "paste"
  readonly gateway?: { readonly baseUrl: string; readonly token: string }
  readonly envPolicy?: AutomationEnvPolicy
}

export interface EngineSessionLaunch {
  readonly key: string
  readonly command: readonly string[]
  readonly firstMessage?: FirstPrompt
  readonly initMarkerPath?: string
  readonly initTimeoutMs?: number
  readonly envPolicy?: AutomationEnvPolicy
}

export function engineSessionKey(taskId: string, tabId = "tab-1"): string {
  return `${taskId}::${tabId}`
}

export class RemoteEngineLaunchError extends Error {
  readonly code = "REMOTE_ENGINE_LAUNCH_UNSUPPORTED"
  constructor(readonly repo: string) {
    super(`hosted engine launch over SSH is not implemented (remote project ${repo})`)
    this.name = "RemoteEngineLaunchError"
  }
}

const cursorImages = new AsyncLocalStorage<boolean>()

export function withCursorImages<T>(run: () => T): T {
  return cursorImages.run(true, run)
}

export function buildEngineSessionLaunch(input: EngineSessionLaunchInput): EngineSessionLaunch {
  const remoteKey = remoteKeyForRepo(input.task.repo) ?? remoteKeyForRepo(input.worktreePath)
  if (remoteKey) throw new RemoteEngineLaunchError(remoteKey)
  const gates = input.protocolGates
  const protocol = protocolSpec(input.task.vendor)
  const remote = (input.isRemoteWorkspace ?? isRemoteWorkspace)(input.worktreePath)
  const imageInput = !remote && !input.envPolicy ? protocol.capabilities?.firstPromptImages : undefined
  let intent = input.promptIntent
  let images: readonly string[] | undefined
  if (imageInput && "prompt" in intent) {
    const message = firstPromptImages(intent.prompt)
    if (message) {
      images = message.images
      intent = { ...intent, prompt: message.text }
    }
  }
  const launchInit = resolveEngineLaunchInit(input.task.repo ?? "", input.worktreePath, intent)
  const notes = (input.readNotes ?? readFieldNotes)(input.task.repo ?? "")
  let argv = withWorktreeProtocol(
    input.argv,
    input.task.vendor,
    input.task.id,
    {
      status: gates?.status,
      notes: gates?.notes,
    },
    notes,
  )
  const repos = exposedRepos(input.task.repos)
  const docsDir = remote ? null : sharedDocsDir(input.task.repo)
  const extraDirs = [
    ...(repos ?? []).filter((r) => !r.primary).map((r) => r.worktreePath),
    ...(docsDir ? [docsDir] : []),
  ]
  if (extraDirs.length) argv = protocol.addDirArgv?.(argv, extraDirs) ?? argv
  if (remote) argv = protocol.remoteWorkspace?.argv(argv, input.worktreePath) ?? argv
  const delivery = input.firstMessageDelivery ?? protocol.firstMessageDelivery ?? "argv"
  const firstText =
    launchInit.firstMessage && repos
      ? `${multiRepoNote(repos)}\n\n${launchInit.firstMessage.text}`
      : launchInit.firstMessage?.text
  let pasteFirstMessage: EngineSessionLaunch["firstMessage"]
  if (images && imageInput) {
    if (imageInput.kind === "argv") argv = imageInput.build(argv, images, firstText ?? "")
    else pasteFirstMessage = { text: firstText ?? "", images }
  } else if (delivery === "paste") pasteFirstMessage = firstText
  else if (firstText) argv = protocol.firstMessageArgv?.(argv, firstText) ?? [...argv, firstText]
  const markerPath = launchInit.initScript ? worktreeInitMarkerPath(input.worktreePath) : undefined
  const initTimeoutMs = resolveRepoInitTimeoutSeconds(input.initTimeoutSeconds) * 1000
  const imageVars =
    !remote && !input.envPolicy && cursorImages.getStore() ? protocol.capabilities?.cursorImageEnv : undefined
  const prefix = Object.entries(imageVars ?? {})
    .map(([key, value]) => `${key}=${quoteShellArg(value)} `)
    .join("")
  const bypass = !images ? protocol.permissionBypass : undefined
  const bypassRange = bypass ? permissionBypassRange(argv, bypass) : null
  const commandIndex = argv.findIndex((arg) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(arg))
  const commandWord = commandIndex >= 0 ? argv[commandIndex] : undefined
  const aliasable =
    bypass !== undefined &&
    bypassRange !== null &&
    commandWord !== undefined &&
    !commandWord.includes("/") &&
    quoteShellArg(commandWord, { bareSafe: true }) === commandWord
  const bypassVars =
    aliasable && bypassRange ? Array.from({ length: bypassRange.count }, (_, i) => `__rove_bypass_${i}`) : []
  const engine =
    prefix +
    argv
      .map((arg, i) => {
        if (aliasable && bypassRange && i >= bypassRange.at && i < bypassRange.at + bypassRange.count) {
          const name = bypassVars[i - bypassRange.at]!
          return `\${${name}:+"$${name}"}`
        }
        return quoteShellArg(arg, { bareSafe: !images })
      })
      .join(" ")
  const worktrees = [
    { repo: input.task.repo, path: input.worktreePath },
    ...(repos ?? []).filter((r) => !r.primary).map((r) => ({ repo: r.repo, path: r.worktreePath })),
  ]
  const roveFolder = !remote && isRoveFolder(canonicalize(input.worktreePath))
  const trusts = roveFolder || (!remote && input.task.kind === "task")
  const itself = trusts && launchesEngineItself(input.argv, protocol)
  const trust = !itself
    ? undefined
    : roveFolder
      ? protocol.trustWorktreeArgv?.([canonicalize(input.worktreePath)], { exact: true })
      : protocol.trustWorktreeArgv?.(worktrees.map((w) => w.path))
  const wrapped = trusts && !itself ? wrappedLaunchPrefix(input.argv, protocol, worktrees) : ""
  const guard =
    aliasable && bypass && bypassRange && commandWord && bypassVars.length > 0
      ? [
          ...bypassVars.map((name, i) => `${name}=${quoteShellArg(argv[bypassRange.at + i]!)}`),
          aliasDisablesVars(commandWord, bypass.present, bypassVars),
          "",
        ].join("\n")
      : ""
  const script =
    guard +
    engineLaunchLine(trust ? `${quoteShellArgv(trust)}\n${engine}` : wrapped + engine, {
      initScript: launchInit.initScript,
      markerPath,
      timeoutSeconds: input.initTimeoutSeconds,
    })
  const taskId = quoteShellArg(input.task.id)
  const tabId = quoteShellArg(input.tabId ?? "tab-1")
  const imageExports = Object.entries(protocol.capabilities?.inlineImageEnv ?? {}).map(
    ([name, value]) => ` ${name}=${quoteShellArg(value)}`,
  )
  const profileEnv = input.task.profile
    ? prepareEngineProfileEnv(sessionProtocol(input.task.vendor), input.task.profile)
    : undefined
  const profileExports = Object.entries(profileEnv ?? {}).map(([name, value]) => ` ${name}=${quoteShellArg(value)}`)
  const gatewayEnv = input.gateway ? protocolSpec(input.task.vendor).gatewayEnv?.(input.gateway) : undefined
  const gatewayExports = Object.entries(gatewayEnv ?? {}).map(([name, value]) => ` ${name}=${quoteShellArg(value)}`)
  const repoExports = (repos ? repoEnv(repos) : []).map(([name, value]) => ` ${name}=${quoteShellArg(value)}`)
  const rxExport = remote ? ` PATH=${quoteShellArg(remoteBinDir(input.worktreePath))}:"$PATH"` : roveCliShimExport()
  const tmuxExport = !remote && tmuxShimEnabled() ? tmuxShimExports(input.task.id, input.tabId ?? "tab-1") : ""
  const identity = `${INSTALLER_PATH_LINE}export ROVE_TASK_ID=${taskId} ROVE_TAB_ID=${tabId}${NESTED_ENGINE_ENV_RESET}${imageExports.join("")}${profileExports.join("")}${gatewayExports.join("")}${repoExports.join("")}${rxExport}${tmuxExport}\n`
  return {
    key: engineSessionKey(input.task.id, input.tabId),
    command: [input.shell, "-ilc", SHELL_SESSION_MARK + identity + quietGitLine() + script],
    ...(pasteFirstMessage ? { firstMessage: pasteFirstMessage } : {}),
    ...(markerPath ? { initMarkerPath: markerPath, initTimeoutMs } : {}),
    ...(input.envPolicy ? { envPolicy: input.envPolicy } : {}),
  }
}
