import { protocolSpec } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { screenErrorLine } from "@sma1lboy/rove-core/engine/screen/screen-state.ts"
import { taskEngineArgv } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { PtyPeekResult, SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { type PtyScope, unclaimedSessions } from "@sma1lboy/rove-daemon/daemon/pty/pty-alias.ts"
import { afterLaunch } from "@sma1lboy/rove-daemon/daemon/pty/pty-shell-session.ts"
import { ApiError } from "../verbs/types.ts"
import { findEngineKey, listSessionsOrNull, openPtyHost } from "./pty-delivery.ts"
import { type TerminalPeekPage, boundedTail } from "./read-output-page.ts"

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
