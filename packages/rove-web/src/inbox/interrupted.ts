import { useState } from "react"
import type { AttentionRow } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import { clock, dayClock } from "../lib/when.ts"
import type { AppModel } from "../model.ts"
import { useStore } from "../store.ts"
import type { StartFailure } from "../terminal/failure/engine-failure.tsx"
import { toast } from "../ui.ts"

const RESUME_CLAIM_MS = 3 * 60_000

export type InterruptedRow = AttentionRow & { readonly interrupted: NonNullable<AttentionRow["interrupted"]> }

export const isInterrupted = (row: AttentionRow | undefined): row is InterruptedRow => row?.interrupted !== undefined

export const isResuming = (row: InterruptedRow, now = Date.now()): boolean =>
  now - (row.interrupted.resumingAt ?? 0) < RESUME_CLAIM_MS

export const isAuto = (row: InterruptedRow, now = Date.now()): boolean =>
  row.interrupted.autoAt !== undefined && !isResuming(row, now)

const STAYS = {
  asking: "workspace.interruptedAsking",
  again: "workspace.interruptedAgain",
  storm: "workspace.interruptedStorm",
} as const

export function interruptedText(row: InterruptedRow, now = Date.now()): string {
  const { reason, stoppedAt, needs, stays, error } = row.interrupted
  const resuming = isResuming(row, now)
  if (needs !== undefined && !resuming)
    return needs ? t("workspace.interruptedMenu", { option: needs }) : t("workspace.interruptedNotReady")
  if (error && !resuming) return t("workspace.interruptedError", { message: error })
  if (reason === "limit") return t("workspace.interruptedLimit")
  const time = now - stoppedAt < 12 * 3_600_000 ? clock(stoppedAt) : dayClock(stoppedAt)
  if (isAuto(row, now)) return t("workspace.interruptedAuto", { time })
  if (stays) return t(STAYS[stays], { time })
  return t(reason === "restart" ? "workspace.interruptedRestart" : "workspace.interruptedExit", { time })
}

export function useInterrupted(model: AppModel, taskId: string, tabId: string | null): InterruptedRow | undefined {
  return useStore(model.tasks)
    ?.attention?.filter(isInterrupted)
    .find((row) => row.taskId === taskId && row.tabId === tabId)
}

interface ResumeReply {
  readonly results: readonly {
    readonly taskId?: string
    readonly status: string
    readonly error?: string
    readonly code?: string
    readonly failure?: StartFailure
  }[]
}

export function useResumeInterrupted(model: AppModel) {
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<StartFailure | undefined>()
  const resume = async (
    tabs?: readonly { readonly taskId: string | null; readonly tabId: string | null }[],
  ): Promise<void> => {
    setBusy(true)
    setFailure(undefined)
    try {
      const replies = await Promise.all(
        /* act-ok: 3 resume button has busy */
        (tabs ?? [{}]).map((at) => model.client.request<ResumeReply>("task.resumeInterrupted", at)),
      )
      const failed = replies.flatMap((reply) => reply.results).filter((result) => result.status === "failed")
      const known = failed.filter((result) => result.failure)
      const held = failed.filter((result) => result.code === "AWAITING_PERMISSION")
      const other = failed.find((result) => !result.failure && result.code !== "AWAITING_PERMISSION")
      setFailure(known[0]?.failure)
      for (const { taskId } of known) if (taskId) void model.refreshTabsNow(taskId)
      if (held.length > 0) toast(t("workspace.interruptedHeld", { count: held.length }), "error")
      if (other)
        toast(
          t("workspace.interruptedFailed", { count: failed.length - held.length, message: other.error ?? "" }),
          "error",
        )
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error")
    } finally {
      setBusy(false)
    }
  }
  return { busy, resume, failure }
}
