/**
 * Interactive PTY host for ACP (`agent-client-protocol`) agents: `rove _acp-bridge`.
 *
 * Bridges a human/API PTY session on stdin/stdout to an ACP agent speaking JSON-RPC 2.0
 * on piped stdio:
 *  - Performs `initialize` + `session/new` (or `session/load` on `--resume`) + optional `session/set_model`
 *  - Streams `session/update` text/thinking/tool calls to both the terminal and Rove's
 *    ACP transcript JSONL store (driving `rove api read-output` and web `TranscriptView`)
 *  - Reports normalized `engine.reportEvent` hooks to the daemon (recording `sessionId` for
 *    resume and driving activity state) and emits OSC 7501 sequences as standalone fallback
 *  - Translates Ctrl+C mid-turn into ACP `session/cancel`
 */

import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { createInterface } from "node:readline"
import { flagValue, switchFlag } from "@sma1lboy/rove-core/lib/argv.ts"
import { connectIfRunning } from "@sma1lboy/rove-daemon/client/daemon-process"
import type { EngineActivityDetail, EngineActivityKind } from "../hook-events.ts"
import { AcpClient } from "./client.ts"
import { acpSessionFilePath, appendAcpTranscriptRecord } from "./history.ts"
import { activityFromAcpStopReason, activityFromAcpUpdate } from "./normalize.ts"
import type {
  AcpPermissionOption,
  AcpPermissionOutcome,
  AcpPermissionRequestParams,
  AcpSessionUpdate,
  AcpToolCallProgressUpdate,
  AcpToolCallUpdate,
} from "./protocol.ts"
import { extractAcpText } from "./protocol.ts"

const TRANSCRIPT_UPDATES = new Set([
  "agent_message_chunk",
  "agent_thought_chunk",
  "user_message_chunk",
  "tool_call",
  "tool_call_update",
])

export interface ParsedAcpBridgeArgs {
  readonly resumeSessionId?: string
  readonly initialPrompt?: string
  readonly model?: string
  readonly bypassPermissions: boolean
  readonly agentArgv: readonly string[]
}

/** Parse `rove _acp-bridge [--resume ID] [--model ID] [--prompt TEXT] [--bypass-permissions] -- <agent-argv...>`. */
export function parseAcpBridgeArgs(argv: readonly string[]): ParsedAcpBridgeArgs {
  const sep = argv.findIndex((token) => token === "--")
  const bridgeFlags = sep >= 0 ? argv.slice(0, sep) : []
  const agentArgv = sep >= 0 ? argv.slice(sep + 1) : argv
  const resumeSessionId = flagValue(bridgeFlags, "--resume")
  const initialPrompt = flagValue(bridgeFlags, "--prompt")
  const model = flagValue(bridgeFlags, "--model")
  const bypassPermissions = switchFlag(bridgeFlags, "--bypass-permissions") === true
  return {
    ...(resumeSessionId ? { resumeSessionId } : {}),
    ...(initialPrompt ? { initialPrompt } : {}),
    ...(model ? { model } : {}),
    bypassPermissions,
    agentArgv,
  }
}

/** True when an ACP `session/update` belongs in the persisted conversation transcript. */
export function isTranscriptAcpUpdate(update: AcpSessionUpdate): boolean {
  return TRANSCRIPT_UPDATES.has(update.sessionUpdate)
}

/** Pick the safest auto-approve option when `--bypass-permissions` is enabled. */
export function pickAutoApproveOption(options: readonly AcpPermissionOption[]): AcpPermissionOutcome {
  const preferred =
    options.find((o) => o.kind === "allow_always") ?? options.find((o) => o.kind === "allow_once") ?? options[0]
  return preferred ? { outcome: "selected", optionId: preferred.optionId } : { outcome: "cancelled" }
}

function osc7501(state: "working" | "blocked" | "done" | "idle" | "error", extra = ""): void {
  process.stdout.write(`\x1b]7501;state=${state}${extra}\x07`)
}

function oscTitle(title: string): void {
  process.stdout.write(`\x1b]0;${title}\x07`)
}

/** Best-effort daemon `engine.reportEvent` sender for Rove-hosted ACP sessions. */
function createDaemonReporter(cwd: string) {
  const taskId = process.env.ROVE_TASK_ID?.trim()
  const tabId = process.env.ROVE_TAB_ID?.trim()
  let rpc: Awaited<ReturnType<typeof connectIfRunning>> = null
  let connecting: Promise<Awaited<ReturnType<typeof connectIfRunning>>> | null = null

  const ensureClient = async () => {
    if (!taskId) return null
    if (rpc) return rpc
    if (!connecting) {
      connecting = connectIfRunning()
        .then((client) => {
          rpc = client
          return client
        })
        .catch(() => null)
        .finally(() => {
          connecting = null
        })
    }
    return connecting
  }

  return {
    async report(
      kind: EngineActivityKind,
      sessionId: string,
      transcriptPath: string,
      detail?: EngineActivityDetail,
    ): Promise<void> {
      const client = await ensureClient()
      if (!client || !taskId) return
      try {
        await client.request("engine.reportEvent", {
          taskId,
          ...(tabId ? { tabId } : {}),
          cwd,
          engine: "acp",
          kind,
          ...(sessionId ? { sessionId } : {}),
          ...(transcriptPath ? { transcriptPath } : {}),
          ...(detail ? { detail } : {}),
        })
      } catch {
        rpc?.close()
        rpc = null
      }
    },
    close(): void {
      rpc?.close()
      rpc = null
    },
  }
}

/** Run `rove _acp-bridge`. Exits with the agent's exit code (or 1 on setup error). */
export async function runAcpBridgeSubcommand(argv: readonly string[]): Promise<void> {
  const parsed = parseAcpBridgeArgs(argv)
  const [cmd, ...cmdArgs] = parsed.agentArgv
  if (!cmd) {
    process.stderr.write("rove _acp-bridge: missing agent command after `--`\n")
    process.exit(2)
  }

  const cwd = process.cwd()
  const child = spawn(cmd, cmdArgs, {
    cwd,
    stdio: ["pipe", "pipe", "inherit"],
    env: process.env,
  })

  if (!child.stdout || !child.stdin) {
    process.stderr.write(`rove _acp-bridge: failed to open stdio pipes for ${cmd}\n`)
    process.exit(1)
  }

  const reporter = createDaemonReporter(cwd)
  let activeSessionId = ""
  let transcriptPath = ""
  let turnActive = false
  let suppressReplay = false
  let awaitingPermission: ((line: string) => void) | null = null
  let streamedNewline = true

  const writeOut = (text: string): void => {
    if (!text) return
    process.stdout.write(text)
    streamedNewline = text.endsWith("\n")
  }

  const ensureNewline = (): void => {
    if (!streamedNewline) writeOut("\n")
  }

  const client = new AcpClient(child.stdout, child.stdin, {
    onUpdate: (sid, update: AcpSessionUpdate) => {
      if (update.sessionUpdate === "session_info_update" && typeof update.title === "string" && update.title.trim()) {
        oscTitle(update.title.trim())
        return
      }
      if (suppressReplay) return
      const targetSid = sid || activeSessionId
      if (targetSid && isTranscriptAcpUpdate(update)) {
        transcriptPath = appendAcpTranscriptRecord(cwd, targetSid, {
          type: "session_update",
          update,
          timestamp: new Date().toISOString(),
        })
      }
      const lifecycle = activityFromAcpUpdate(update)
      if (lifecycle && targetSid) {
        void reporter.report(lifecycle.kind, targetSid, transcriptPath, lifecycle.detail)
      }
      renderUpdateToTerminal(update, writeOut, ensureNewline)
    },
    onPermissionRequest: async (params: AcpPermissionRequestParams): Promise<AcpPermissionOutcome> => {
      if (parsed.bypassPermissions) return pickAutoApproveOption(params.options)
      ensureNewline()
      const label = params.toolCall?.title ?? params.toolCall?.name ?? "Tool permission"
      osc7501("blocked", ":kind=permission")
      void reporter.report("awaiting-input", activeSessionId, transcriptPath, {
        waiting: "permission",
        note: label,
      })
      writeOut(`\n[permission] ${label}\n`)
      params.options.forEach((opt, i) => writeOut(`  ${i + 1}) ${opt.name}\n`))
      writeOut("Select option (number, or empty to cancel): ")
      const choice = await new Promise<string>((resolve) => {
        awaitingPermission = resolve
      })
      awaitingPermission = null
      osc7501("working")
      void reporter.report("turn-start", activeSessionId, transcriptPath)
      const idx = Number.parseInt(choice.trim(), 10) - 1
      const picked = Number.isInteger(idx) && idx >= 0 ? params.options[idx] : undefined
      return picked ? { outcome: "selected", optionId: picked.optionId } : { outcome: "cancelled" }
    },
  })

  const exitPromise = new Promise<number>((resolve) => {
    child.on("exit", (code) => resolve(code ?? 0))
    child.on("error", (err) => {
      process.stderr.write(`rove _acp-bridge: failed to launch ${cmd}: ${err.message}\n`)
      resolve(1)
    })
  })

  let initRes: Awaited<ReturnType<AcpClient["initialize"]>>
  try {
    initRes = await client.initialize()
  } catch (err) {
    process.stderr.write(`rove _acp-bridge: initialize failed: ${err instanceof Error ? err.message : String(err)}\n`)
    child.kill()
    process.exit(1)
  }

  const agentName = initRes.agentInfo?.title ?? initRes.agentInfo?.name ?? cmd
  oscTitle(agentName)

  let resumedExisting = false
  try {
    if (parsed.resumeSessionId && initRes.agentCapabilities?.loadSession) {
      activeSessionId = parsed.resumeSessionId
      transcriptPath = acpSessionFilePath(cwd, activeSessionId)
      resumedExisting = existsSync(transcriptPath)
      suppressReplay = resumedExisting
      try {
        await client.loadSession(activeSessionId, cwd)
      } finally {
        suppressReplay = false
      }
    } else {
      const created = await client.newSession(cwd)
      activeSessionId = created.sessionId
    }
  } catch (err) {
    process.stderr.write(
      `rove _acp-bridge: session setup failed: ${err instanceof Error ? err.message : String(err)}\n`,
    )
    child.kill()
    process.exit(1)
  }

  if (parsed.model) {
    try {
      await client.setModel(activeSessionId, parsed.model)
    } catch (err) {
      process.stderr.write(
        `rove _acp-bridge: session/set_model(${parsed.model}) ignored: ${err instanceof Error ? err.message : String(err)}\n`,
      )
    }
  }

  if (!resumedExisting) {
    transcriptPath = appendAcpTranscriptRecord(cwd, activeSessionId, {
      type: "session_meta",
      sessionId: activeSessionId,
      cwd,
      agentName,
      ...(initRes.agentInfo?.version ? { agentVersion: initRes.agentInfo.version } : {}),
      timestamp: new Date().toISOString(),
    })
  }
  await reporter.report("session-start", activeSessionId, transcriptPath)
  osc7501("idle")
  writeOut(`${agentName} (ACP session ${activeSessionId})\n`)

  const runTurn = async (promptText: string): Promise<void> => {
    const text = promptText.trim()
    if (!text) return
    turnActive = true
    transcriptPath = appendAcpTranscriptRecord(cwd, activeSessionId, {
      type: "user_message",
      text,
      timestamp: new Date().toISOString(),
    })
    osc7501("working")
    await reporter.report("turn-start", activeSessionId, transcriptPath)
    try {
      const res = await client.prompt(activeSessionId, text)
      ensureNewline()
      transcriptPath = appendAcpTranscriptRecord(cwd, activeSessionId, {
        type: "turn_end",
        stopReason: res.stopReason,
        timestamp: new Date().toISOString(),
      })
      const endKind = activityFromAcpStopReason(res.stopReason)
      osc7501(res.stopReason === "cancelled" ? "idle" : "done")
      await reporter.report(endKind, activeSessionId, transcriptPath)
    } catch (err) {
      ensureNewline()
      const msg = err instanceof Error ? err.message : String(err)
      writeOut(`\x1b[31mError: ${msg}\x1b[0m\n`)
      transcriptPath = appendAcpTranscriptRecord(cwd, activeSessionId, {
        type: "turn_end",
        stopReason: "error",
        error: msg,
        timestamp: new Date().toISOString(),
      })
      osc7501("error")
      await reporter.report("turn-failed", activeSessionId, transcriptPath, { failure: "other", note: msg })
    } finally {
      turnActive = false
    }
  }

  const rl = createInterface({ input: process.stdin, output: process.stdout, prompt: "\n> " })
  // Advertise DECSET 2004 so Rove's `awaitPasteReady` delivers follow-up prompts immediately.
  process.stdout.write("\x1b[?2004h")

  const shutdown = (code: number): void => {
    process.stdout.write("\x1b[?2004l")
    void reporter.report("session-end", activeSessionId, transcriptPath).finally(() => reporter.close())
    client.close()
    child.kill()
    process.exit(code)
  }

  const handleInterrupt = (): void => {
    if (turnActive && activeSessionId) {
      client.cancel(activeSessionId)
      return
    }
    shutdown(0)
  }

  process.on("SIGINT", handleInterrupt)
  rl.on("SIGINT", handleInterrupt)

  const queue: string[] = []
  let draining = false

  const drain = async (): Promise<void> => {
    if (draining) return
    draining = true
    while (queue.length > 0) {
      const next = queue.shift()
      if (next !== undefined) await runTurn(next)
    }
    draining = false
    if (!child.killed && child.exitCode === null) rl.prompt()
  }

  rl.on("line", (line) => {
    // Strip bracketed paste wrappers if the terminal sent them raw.
    const clean = line.replaceAll("\x1b[200~", "").replaceAll("\x1b[201~", "")
    if (awaitingPermission) {
      awaitingPermission(clean)
      return
    }
    if (!clean.trim()) {
      if (!turnActive) rl.prompt()
      return
    }
    queue.push(clean)
    void drain()
  })

  rl.on("close", () => {
    process.stdout.write("\x1b[?2004l")
    void reporter.report("session-end", activeSessionId, transcriptPath).finally(() => reporter.close())
    client.close()
    child.kill()
  })

  if (parsed.initialPrompt) {
    queue.push(parsed.initialPrompt)
    void drain()
  } else {
    rl.prompt()
  }

  const code = await exitPromise
  process.stdout.write("\x1b[?2004l")
  await reporter.report("session-end", activeSessionId, transcriptPath)
  reporter.close()
  rl.close()
  client.close()
  process.exit(code)
}

function renderUpdateToTerminal(
  update: AcpSessionUpdate,
  writeOut: (s: string) => void,
  ensureNewline: () => void,
): void {
  if (update.sessionUpdate === "agent_message_chunk") {
    writeOut(extractAcpText(update.content))
    return
  }
  if (update.sessionUpdate === "agent_thought_chunk") {
    const text = extractAcpText(update.content)
    if (text) writeOut(`\x1b[2m${text}\x1b[0m`)
    return
  }
  if (update.sessionUpdate === "tool_call") {
    const call = update as AcpToolCallUpdate
    ensureNewline()
    writeOut(`\x1b[2m[tool] ${call.name ?? call.title ?? call.toolCallId}\x1b[0m\n`)
    return
  }
  if (update.sessionUpdate === "tool_call_update") {
    const progress = update as AcpToolCallProgressUpdate
    if (progress.status === "failed") {
      ensureNewline()
      writeOut(`\x1b[31m[tool failed] ${progress.name ?? progress.title ?? progress.toolCallId}\x1b[0m\n`)
    }
  }
}
