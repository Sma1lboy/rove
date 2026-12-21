import { type ChildProcess, spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { type Interface, createInterface } from "node:readline"
import { flagValue, switchFlag } from "@sma1lboy/rove-core/lib/pure/argv.ts"
import { createDaemonReporter } from "../../hooks/daemon-reporter.ts"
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

export function isTranscriptAcpUpdate(update: AcpSessionUpdate): boolean {
  return TRANSCRIPT_UPDATES.has(update.sessionUpdate)
}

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

export function pastedLines(submit: (text: string) => void): {
  key(name: string | undefined): void
  line(line: string): void
} {
  let pasting = false
  let held: string[] = []
  return {
    key: (name) => {
      if (name === "paste-start") pasting = true
      else if (name === "paste-end") pasting = false
    },
    line: (line) => {
      if (pasting) return void held.push(line)
      const text = [...held, line].join("\n")
      held = []
      submit(text)
    },
  }
}

interface BridgeState {
  readonly cwd: string
  readonly reporter: ReturnType<typeof createDaemonReporter>
  readonly bypassPermissions: boolean
  activeSessionId: string
  transcriptPath: string
  turnActive: boolean
  suppressReplay: boolean
  awaitingPermission: ((line: string) => void) | null
  streamedNewline: boolean
  writeOut(text: string): void
  ensureNewline(): void
}

function createBridgeState(cwd: string, bypassPermissions: boolean): BridgeState {
  const state: BridgeState = {
    cwd,
    reporter: createDaemonReporter(cwd, "acp"),
    bypassPermissions,
    activeSessionId: "",
    transcriptPath: "",
    turnActive: false,
    suppressReplay: false,
    awaitingPermission: null,
    streamedNewline: true,
    writeOut(text: string) {
      if (!text) return
      process.stdout.write(text)
      state.streamedNewline = text.endsWith("\n")
    },
    ensureNewline() {
      if (!state.streamedNewline) state.writeOut("\n")
    },
  }
  return state
}

function createBridgeClient(child: ChildProcess, state: BridgeState): AcpClient {
  return new AcpClient(child.stdout!, child.stdin!, {
    onUpdate: (sid, update: AcpSessionUpdate) => {
      if (update.sessionUpdate === "session_info_update" && typeof update.title === "string" && update.title.trim()) {
        oscTitle(update.title.trim())
        return
      }
      if (state.suppressReplay) return
      const targetSid = sid || state.activeSessionId
      if (targetSid && isTranscriptAcpUpdate(update)) {
        state.transcriptPath = appendAcpTranscriptRecord(state.cwd, targetSid, {
          type: "session_update",
          update,
          timestamp: new Date().toISOString(),
        })
      }
      const lifecycle = activityFromAcpUpdate(update)
      if (lifecycle && targetSid) {
        void state.reporter.report(lifecycle.kind, targetSid, state.transcriptPath, lifecycle.detail)
      }
      renderUpdateToTerminal(update, state.writeOut, state.ensureNewline)
    },
    onPermissionRequest: async (params: AcpPermissionRequestParams): Promise<AcpPermissionOutcome> => {
      if (state.bypassPermissions) return pickAutoApproveOption(params.options)
      state.ensureNewline()
      const label = params.toolCall?.title ?? params.toolCall?.name ?? "Tool permission"
      osc7501("blocked", ":kind=permission")
      void state.reporter.report("awaiting-input", state.activeSessionId, state.transcriptPath, {
        waiting: "permission",
        note: label,
      })
      state.writeOut(`\n[permission] ${label}\n`)
      params.options.forEach((opt, i) => state.writeOut(`  ${i + 1}) ${opt.name}\n`))
      state.writeOut("Select option (number, or empty to cancel): ")
      const choice = await new Promise<string>((resolve) => {
        state.awaitingPermission = resolve
      })
      state.awaitingPermission = null
      osc7501("working")
      void state.reporter.report("turn-start", state.activeSessionId, state.transcriptPath)
      const idx = Number.parseInt(choice.trim(), 10) - 1
      const picked = Number.isInteger(idx) && idx >= 0 ? params.options[idx] : undefined
      return picked ? { outcome: "selected", optionId: picked.optionId } : { outcome: "cancelled" }
    },
  })
}

async function setupBridgeSession(
  client: AcpClient,
  child: ChildProcess,
  state: BridgeState,
  parsed: ParsedAcpBridgeArgs,
  cmd: string,
): Promise<void> {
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
      state.activeSessionId = parsed.resumeSessionId
      state.transcriptPath = acpSessionFilePath(state.cwd, state.activeSessionId)
      resumedExisting = existsSync(state.transcriptPath)
      state.suppressReplay = resumedExisting
      try {
        await client.loadSession(state.activeSessionId, state.cwd)
      } finally {
        state.suppressReplay = false
      }
    } else {
      const created = await client.newSession(state.cwd)
      state.activeSessionId = created.sessionId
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
      await client.setModel(state.activeSessionId, parsed.model)
    } catch (err) {
      process.stderr.write(
        `rove _acp-bridge: session/set_model(${parsed.model}) ignored: ${err instanceof Error ? err.message : String(err)}\n`,
      )
    }
  }

  if (!resumedExisting) {
    state.transcriptPath = appendAcpTranscriptRecord(state.cwd, state.activeSessionId, {
      type: "session_meta",
      sessionId: state.activeSessionId,
      cwd: state.cwd,
      agentName,
      ...(initRes.agentInfo?.version ? { agentVersion: initRes.agentInfo.version } : {}),
      timestamp: new Date().toISOString(),
    })
  }
  await state.reporter.report("session-start", state.activeSessionId, state.transcriptPath)
  osc7501("idle")
  state.writeOut(`${agentName} (ACP session ${state.activeSessionId})\n`)
}

async function runBridgeTurn(client: AcpClient, state: BridgeState, promptText: string): Promise<void> {
  const text = promptText.trim()
  if (!text) return
  state.turnActive = true
  state.transcriptPath = appendAcpTranscriptRecord(state.cwd, state.activeSessionId, {
    type: "user_message",
    text,
    timestamp: new Date().toISOString(),
  })
  osc7501("working")
  await state.reporter.report("turn-start", state.activeSessionId, state.transcriptPath)
  try {
    const res = await client.prompt(state.activeSessionId, text)
    state.ensureNewline()
    state.transcriptPath = appendAcpTranscriptRecord(state.cwd, state.activeSessionId, {
      type: "turn_end",
      stopReason: res.stopReason,
      timestamp: new Date().toISOString(),
    })
    const endKind = activityFromAcpStopReason(res.stopReason)
    osc7501(res.stopReason === "cancelled" ? "idle" : "done")
    await state.reporter.report(endKind, state.activeSessionId, state.transcriptPath)
  } catch (err) {
    state.ensureNewline()
    const msg = err instanceof Error ? err.message : String(err)
    state.writeOut(`\x1b[31mError: ${msg}\x1b[0m\n`)
    state.transcriptPath = appendAcpTranscriptRecord(state.cwd, state.activeSessionId, {
      type: "turn_end",
      stopReason: "error",
      error: msg,
      timestamp: new Date().toISOString(),
    })
    osc7501("error")
    await state.reporter.report("turn-failed", state.activeSessionId, state.transcriptPath, {
      failure: "other",
      note: msg,
    })
  } finally {
    state.turnActive = false
  }
}

function attachBridgeReadline(
  client: AcpClient,
  child: ChildProcess,
  state: BridgeState,
  parsed: ParsedAcpBridgeArgs,
): Interface {
  const rl = createInterface({ input: process.stdin, output: process.stdout, prompt: "\n> " })
  process.stdout.write("\x1b[?2004h")

  const shutdown = (code: number): void => {
    process.stdout.write("\x1b[?2004l")
    void state.reporter
      .report("session-end", state.activeSessionId, state.transcriptPath)
      .finally(() => state.reporter.close())
    client.close()
    child.kill()
    process.exit(code)
  }

  const handleInterrupt = (): void => {
    if (state.turnActive && state.activeSessionId) {
      client.cancel(state.activeSessionId)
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
      if (next !== undefined) await runBridgeTurn(client, state, next)
    }
    draining = false
    if (!child.killed && child.exitCode === null) rl.prompt()
  }

  const pasted = pastedLines((line) => {
    const clean = line.replaceAll("\x1b[200~", "").replaceAll("\x1b[201~", "")
    if (state.awaitingPermission) {
      state.awaitingPermission(clean)
      return
    }
    if (!clean.trim()) {
      if (!state.turnActive) rl.prompt()
      return
    }
    queue.push(clean)
    void drain()
  })
  process.stdin.on("keypress", (_text: string, key?: { name?: string }) => pasted.key(key?.name))
  rl.on("line", pasted.line)

  rl.on("close", () => {
    process.stdout.write("\x1b[?2004l")
    void state.reporter
      .report("session-end", state.activeSessionId, state.transcriptPath)
      .finally(() => state.reporter.close())
    client.close()
    child.kill()
  })

  if (parsed.initialPrompt) {
    queue.push(parsed.initialPrompt)
    void drain()
  } else {
    rl.prompt()
  }
  return rl
}

export async function runAcpBridgeSubcommand(argv: readonly string[]): Promise<void> {
  const parsed = parseAcpBridgeArgs(argv)
  const [cmd, ...cmdArgs] = parsed.agentArgv
  if (!cmd) {
    process.stderr.write("rove _acp-bridge: missing agent command after `--`\n")
    process.exit(2)
  }

  const cwd = process.cwd()
  const child = spawn(cmd, cmdArgs, { cwd, stdio: ["pipe", "pipe", "inherit"], env: process.env })
  if (!child.stdout || !child.stdin) {
    process.stderr.write(`rove _acp-bridge: failed to open stdio pipes for ${cmd}\n`)
    process.exit(1)
  }

  const state = createBridgeState(cwd, parsed.bypassPermissions)
  const client = createBridgeClient(child, state)
  const exitPromise = new Promise<number>((resolve) => {
    child.on("exit", (code) => resolve(code ?? 0))
    child.on("error", (err) => {
      process.stderr.write(`rove _acp-bridge: failed to launch ${cmd}: ${err.message}\n`)
      resolve(1)
    })
  })

  await setupBridgeSession(client, child, state, parsed, cmd)
  const rl = attachBridgeReadline(client, child, state, parsed)

  const code = await exitPromise
  process.stdout.write("\x1b[?2004l")
  await state.reporter.report("session-end", state.activeSessionId, state.transcriptPath)
  state.reporter.close()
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
