import { AT_MENU, ENGINE_DRAFT, type PtyPeekResult } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { Terminal } from "@xterm/headless"
import { ApiError } from "../../lib/pure/api-error.ts"
import type { ScreenRow } from "../../types/screen-chat.ts"
import type { VendorId } from "../../types/vendor.ts"
import { textOf } from "../adapters/claude-code-local/screen-chat-menu.ts"
import { protocolSpec, sessionProtocol } from "../core/engine-presets.ts"
import { headlessRunning } from "../headless/live.ts"
import { type EngineWaits, engineInputTyped, engineWaits, hasEngineInput } from "../screen/screen-input.ts"
import { screenRows } from "../screen/screen-rows.ts"
import { classifyScreen } from "../screen/screen-state.ts"
import type { HostedSessionRpc } from "./hosted-session.ts"

const INPUT_POLL_MS = 250
const INPUT_WAIT_MS = 5_000
const START_WAIT_MS = 20_000
const STILL_MS = 3_000

export const questionHint = (taskId = "", tabId?: string): string =>
  `If it is a question card and the user has decided: rove api question-answer --task-id ${taskId}${tabId ? ` --tab ${tabId}` : ""}`

function notSent(key: string, waits: EngineWaits | null): ApiError {
  const [taskId, tabId] = key.split("::")
  const option = waits?.for === "menu" ? waits.option : undefined
  return new ApiError(
    waits?.for === "shell"
      ? `not sent: the input box in ${tabId} of task ${taskId} is in shell mode ("!"), so the message would run as a command`
      : waits
        ? `not sent: ${tabId} of task ${taskId} is showing a menu${option ? ` with "${option}" highlighted` : ""}, and Enter would pick it`
        : `not sent: ${tabId} of task ${taskId} has not shown its input box yet`,
    AT_MENU,
    {
      taskId,
      tabIds: [tabId],
      needs: option ?? "",
      hint: `deal with what the session's terminal shows, then send again; read it with read-output --source terminal${waits?.for === "menu" ? `. ${questionHint(taskId, tabId)}` : ""}`,
      nextCommandArgs: ["api", "read-output", "--task-id", taskId, "--source", "terminal"],
    },
  )
}

export interface EngineInputWait {
  readonly starting?: boolean
  readonly boxOnly?: boolean
  readonly engineUp?: () => Promise<boolean>
  readonly launchedAt?: number
  readonly timeoutMs?: number
  readonly menuTimeoutMs?: number
  readonly intervalMs?: number
  readonly sleep?: (ms: number) => Promise<void>
}

export async function awaitEngineInput(
  rpc: HostedSessionRpc,
  key: string,
  vendor: VendorId | null | undefined,
  opts: EngineInputWait = {},
): Promise<void> {
  if (!vendor) return
  const protocol = sessionProtocol(vendor)
  const manifest = protocolSpec(vendor).screenManifest
  const boxed = hasEngineInput(protocol)
  if (!boxed && !(manifest && opts.starting)) return
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const untilIdle = manifest?.rules.some((rule) => rule.state === "idle")
  const began = Date.now()
  let menuSeen = began
  let shown = ""
  let stillSince = began
  const limit = opts.timeoutMs ?? (opts.starting ? START_WAIT_MS : INPUT_WAIT_MS)
  const [taskId = "", tabId = ""] = key.split("::")
  for (;;) {
    if (headlessRunning(taskId, tabId)) return
    const rows = await hostedScreenRows(rpc, key, opts.launchedAt)
    if (rows === null) return
    const screen = rows.map((row) => textOf(row).trimEnd()).join("\n")
    const changed = screen !== shown
    if (changed) {
      shown = screen
      stillSince = Date.now()
    }
    const state = manifest && classifyScreen(manifest, screen)
    let waits: EngineWaits | null = !untilIdle || state === "idle" ? { for: "input" } : null
    if (boxed) waits = engineWaits(protocol, rows, opts)
    if (state === "blocked" && waits?.for !== "menu" && waits?.for !== "shell") waits = { for: "menu" }
    if (waits?.for === "input" || (changed && opts.engineUp && !(await opts.engineUp()))) return
    const patient = Date.now() - began < (opts.menuTimeoutMs ?? 0)
    if (waits) {
      if (!patient) throw notSent(key, waits)
      menuSeen = Date.now()
    } else if (Date.now() - menuSeen >= limit) {
      const settled = !opts.starting || (!opts.boxOnly && Date.now() - stillSince >= STILL_MS)
      if (!boxed || (settled && screen.trim() !== "")) return
      if (!patient) throw notSent(key, null)
    }
    await sleep(opts.intervalMs ?? INPUT_POLL_MS)
  }
}

export async function inputBoxShown(
  rpc: HostedSessionRpc,
  key: string,
  vendor: VendorId | null | undefined,
): Promise<boolean> {
  const protocol = sessionProtocol(vendor ?? undefined)
  if (!vendor || !hasEngineInput(protocol)) return true
  return engineWaits(protocol, (await hostedScreenRows(rpc, key)) ?? [])?.for === "input"
}

export async function engineWorking(
  rpc: HostedSessionRpc,
  key: string,
  vendor: VendorId | null | undefined,
): Promise<boolean> {
  const manifest = vendor ? protocolSpec(vendor).screenManifest : undefined
  const screen = manifest && (await hostedScreen(rpc, key))
  return Boolean(manifest && screen && classifyScreen(manifest, screen) === "working")
}

export async function inputBoxEmpty(
  rpc: HostedSessionRpc,
  key: string,
  vendor: VendorId | null | undefined,
): Promise<boolean> {
  const protocol = sessionProtocol(vendor ?? undefined)
  const rows = (await hostedScreenRows(rpc, key)) ?? []
  return engineWaits(protocol, rows)?.for === "input" && !engineInputTyped(protocol, rows)
}

export async function refuseUnclearInput(
  rpc: HostedSessionRpc,
  key: string,
  vendor: VendorId | null | undefined,
  bracketed: boolean,
): Promise<void> {
  const protocol = sessionProtocol(vendor ?? undefined)
  const rows = (await hostedScreenRows(rpc, key)) ?? []
  const waits = engineWaits(protocol, rows)
  if (!bracketed || waits?.for !== "input") throw notSent(key, waits)
  if (!engineInputTyped(protocol, rows)) return
  const [taskId, tabId] = key.split("::")
  throw new ApiError(
    `not sent: the message box in ${tabId} of task ${taskId} holds text that was not sent, and this message would join it`,
    ENGINE_DRAFT,
    { taskId, tabId, hint: "send or clear that text in the terminal" },
  )
}

export async function highlightedOption(
  rpc: HostedSessionRpc,
  key: string,
  vendor: VendorId | null | undefined,
): Promise<string | undefined> {
  const waits = engineWaits(sessionProtocol(vendor ?? undefined), (await hostedScreenRows(rpc, key)) ?? [])
  return waits?.for === "menu" ? waits.option : undefined
}

async function readHostedTerminal<T>(
  rpc: HostedSessionRpc,
  key: string,
  read: (terminal: Terminal, peek: PtyPeekResult) => T,
  since?: number,
): Promise<T | null> {
  const { Terminal } = await import("@xterm/headless")
  const { Unicode11Addon } = await import("@xterm/addon-unicode11")
  const look = (from?: number) =>
    rpc.request<PtyPeekResult>("pty.peek", { key, ...(from ? { sinceOffset: from } : { preamble: true }) })
  let peek = await look(since)
  if (!since && peek.launchedAt) {
    const own = await look(peek.launchedAt)
    if (own.sinceValid) peek = own
  }
  if (!peek.alive) return null
  const terminal = new Terminal({
    cols: peek.cols ?? 80,
    rows: peek.rows ?? 24,
    allowProposedApi: true,
    scrollback: 0,
  })
  terminal.loadAddon(new Unicode11Addon())
  terminal.unicode.activeVersion = "11"
  try {
    const bytes = Buffer.from(peek.data, "base64")
    if (bytes.length) await new Promise<void>((resolve) => terminal.write(bytes, resolve))
    return read(terminal, peek)
  } finally {
    terminal.dispose()
  }
}

export const hostedScreenRows = (rpc: HostedSessionRpc, key: string, since?: number): Promise<ScreenRow[] | null> =>
  readHostedTerminal(rpc, key, screenRows, since)

export interface SeenScreen {
  readonly rows: ScreenRow[]
  readonly offset: number
  readonly inputAt?: number
  readonly handAt?: number
  readonly run?: string
}

export const hostedScreenSeen = (rpc: HostedSessionRpc, key: string): Promise<SeenScreen | null> =>
  readHostedTerminal(rpc, key, (terminal, { offset, inputAt, handAt, pid, launchedAt = 0 }) => ({
    rows: screenRows(terminal),
    offset,
    inputAt,
    handAt,
    run: `${pid ?? 0}.${launchedAt}`,
  }))

export const hostedScreen = (rpc: HostedSessionRpc, key: string): Promise<string | null> =>
  readHostedTerminal(rpc, key, (terminal) => {
    const buffer = terminal.buffer.active
    return Array.from(
      { length: terminal.rows },
      (_, row) => buffer.getLine(buffer.baseY + row)?.translateToString(true) ?? "",
    ).join("\n")
  })
