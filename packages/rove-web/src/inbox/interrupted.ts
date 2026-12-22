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

export function interruptedText({ interrupted: { reason, stoppedAt } }: InterruptedRow, now = Date.now()): string {
  const time = now - stoppedAt < 12 * 3_600_000 ? clock(stoppedAt) : dayClock(stoppedAt)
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
        (tabs ?? [{}]).map((at) => model.client.request<ResumeReply>("task.resumeInterrupted", at)),
      )
      const failed = replies.flatMap((reply) => reply.results).filter((result) => result.status === "failed")
      const known = failed.filter((result) => result.failure)
      setFailure(known[0]?.failure)
      for (const { taskId } of known) if (taskId) void model.refreshTabsNow(taskId)
      if (failed.length > known.length)
        toast(t("workspace.interruptedFailed", { count: failed.length, message: failed[0]?.error ?? "" }), "error")
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error")
    } finally {
      setBusy(false)
    }
  }
  return { busy, resume, failure }
}
