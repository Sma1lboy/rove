import { textOf } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/screen-chat-menu.ts"
import { protocolSpec, sessionProtocol } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { screenChatParser } from "@sma1lboy/rove-core/engine/screen/screen-chat.ts"
import { engineWaits, hasEngineInput } from "@sma1lboy/rove-core/engine/screen/screen-input.ts"
import { screenErrorLine } from "@sma1lboy/rove-core/engine/screen/screen-state.ts"
import { type EngineWait, asksTrust, engineWait } from "@sma1lboy/rove-core/engine/screen/setup-screen.ts"
import { hostedScreenRows } from "@sma1lboy/rove-core/engine/session/hosted-screen-readiness.ts"
import { taskEngineArgv } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { ScreenRow } from "@sma1lboy/rove-core/types/screen-chat.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { PtyPeekResult, SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { type PtyScope, unclaimedSessions } from "@sma1lboy/rove-daemon/daemon/pty/pty-alias.ts"
import { afterLaunch } from "@sma1lboy/rove-daemon/daemon/pty/pty-shell-session.ts"
import { ApiError } from "../verbs/types.ts"
import { findEngineKey, listSessionsOrNull, openPtyHost } from "./pty-delivery.ts"
import { type ReadOutputEnvelope, type TerminalPeekPage, boundedTail } from "./read-output-page.ts"

export async function peekTaskTerminal(
  taskId: string,
  engineBin: string | undefined,
  tab: string | undefined,
  sinceOffset?: number,
  scope?: PtyScope,
  visitor = false,
): Promise<TerminalPeekPage | null | "host-unreachable"> {
  const host = await openPtyHost()
  if (!host) return "host-unreachable"
  try {
    let key: string | undefined
    const sessions = tab && !visitor ? [] : await listSessionsOrNull(host.rpc)
    if (sessions === null) return "host-unreachable"
    if (tab) {
      key = `${taskId}::${tab}`
    } else {
      key =
        findEngineKey(sessions, taskId, engineBin, scope) ??
        unclaimedSessions(sessions, scope).find((s) => s.key === `${taskId}::tab-1`)?.key
    }
    if (!key) return null
    let res: PtyPeekResult
    try {
      res = await host.rpc.request<PtyPeekResult>("pty.peek", { key, sinceOffset: visitor ? undefined : sinceOffset })
    } catch {
      return "host-unreachable"
    }
    if (!res.exists) {
      if (tab) {
        throw new ApiError(
          `tab ${tab} has no hosted session on task ${taskId} — see \`rove api pty-list\` for live tabs`,
          "TAB_NOT_FOUND",
        )
      }
      return null
    }
    const all = Buffer.from(res.data, "base64")
    const launching = sessions.some((session) => session.key === key && session.launchRunning)
    return {
      key,
      pid: res.pid,
      offset: res.offset,
      text: (visitor ? afterLaunch(all, res.offset, res.launchedAt ?? 0, launching, sinceOffset) : all).toString(
        "utf8",
      ),
      cols: res.cols,
      sinceValid: visitor ? sinceOffset !== undefined && sinceOffset >= res.offset - all.length : res.sinceValid,
      live: res.alive,
      exit: res.exit ?? null,
    }
  } catch (err) {
    if (err instanceof ApiError) throw err
    return null
  } finally {
    host.close()
  }
}

export async function engineScreenError(
  task: SerializedTask,
  opts: { readonly last?: boolean } = {},
): Promise<string | undefined> {
  const pattern = protocolSpec(task.vendor as VendorId | undefined).errorLine
  if (!pattern) return undefined
  try {
    const alias = task.ptyAlias
    const page = await peekTaskTerminal(alias?.taskId ?? task.id, taskEngineArgv(task)[0], alias?.tabId)
    if (!page || page === "host-unreachable") return undefined
    return screenErrorLine(pattern, boundedTail(page.text, undefined, page.cols).tail, opts)
  } catch {
    return undefined
  }
}

export interface TerminalWaits {
  readonly waits?: EngineWait
  readonly asks?: "trust"
  readonly said?: boolean
}

export function unreadScreen(vendor: VendorId, rows: readonly ScreenRow[]): TerminalWaits {
  const protocol = sessionProtocol(vendor)
  const box = engineWaits(protocol, rows)
  const chat = screenChatParser(protocol)?.(rows)
  if (!box || !chat || chat.working) return {}
  const said = chat.blocks.some((block) => block.kind !== "note")
  if (box.for === "input") return { said }
  return box.for === "menu" && !said && !chat.menu ? { waits: "setup" } : {}
}

async function rowsOf(key: string): Promise<ScreenRow[] | null> {
  const host = await openPtyHost()
  if (!host) return null
  try {
    return await hostedScreenRows(host.rpc, key)
  } catch {
    return null
  } finally {
    host.close()
  }
}

export async function terminalWaits(
  vendor: VendorId | undefined,
  { terminal, fallbackReason }: Pick<ReadOutputEnvelope, "terminal" | "fallbackReason">,
  key: string | undefined,
  read: (key: string) => Promise<ScreenRow[] | null> = rowsOf,
): Promise<TerminalWaits> {
  const drawn = vendor !== undefined && terminal?.live === true && hasEngineInput(sessionProtocol(vendor))
  const rows = drawn && key ? await read(key) : null
  const tail = rows ? rows.map(textOf) : (terminal?.tail ?? [])
  const waits = await engineWait(vendor, terminal && { live: terminal.live, tail })
  if (waits) return { waits, ...(asksTrust(vendor, tail) ? { asks: "trust" as const } : {}) }
  const unread = fallbackReason === "history_missing" || fallbackReason === "history_unreadable"
  return vendor && rows && unread ? unreadScreen(vendor, rows) : {}
}
