import { useState } from "react"
import type { AttentionRow } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import { clock, dayClock } from "../lib/when.ts"
import type { AppModel } from "../model.ts"
import { useStore } from "../store.ts"
import { toast } from "../ui.ts"

// The daemon lets a continue whose client died be claimed again after this long.
const RESUME_CLAIM_MS = 3 * 60_000

export type InterruptedRow = AttentionRow & { readonly interrupted: NonNullable<AttentionRow["interrupted"]> }

export const isInterrupted = (row: AttentionRow | undefined): row is InterruptedRow => row?.interrupted !== undefined

export const isResuming = (row: InterruptedRow, now = Date.now()): boolean =>
  now - (row.interrupted.resumingAt ?? 0) < RESUME_CLAIM_MS

export function interruptedText({ interrupted: { reason, stoppedAt } }: InterruptedRow, now = Date.now()): string {
  const time = now - stoppedAt < 12 * 3_600_000 ? clock(stoppedAt) : dayClock(stoppedAt)
  return t(reason === "restart" ? "workspace.interruptedRestart" : "workspace.interruptedExit", { time })
}

export function useInterrupted(model: AppModel, taskId: string, tabId: string | null): InterruptedRow | undefined {
  return useStore(model.tasks)
    ?.attention.filter(isInterrupted)
    .find((row) => row.taskId === taskId && row.tabId === tabId)
}

interface ResumeReply {
  readonly results: readonly { readonly status: string; readonly error?: string }[]
}

/** Continue one tab, or every interrupted session when `at` is absent. The daemon sends each one once. */
export function useResumeInterrupted(model: AppModel) {
  const [busy, setBusy] = useState(false)
  const resume = async (at?: { readonly taskId: string; readonly tabId: string | null }): Promise<void> => {
    setBusy(true)
    try {
      const { results } = await model.client.request<ResumeReply>("task.resumeInterrupted", at ?? {})
      const failed = results.filter((result) => result.status === "failed")
      if (failed.length > 0)
        toast(t("workspace.interruptedFailed", { count: failed.length, message: failed[0]?.error ?? "" }), "error")
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error")
    } finally {
      setBusy(false)
    }
  }
  return { busy, resume }
}
