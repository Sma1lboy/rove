import { useCallback, useEffect, useRef, useState } from "react"
import { type BridgeClient, BridgeRequestError } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { type StartFailure, startFailureOf } from "../terminal/failure/engine-failure.tsx"
import { UploadFailure } from "../transcript/uploads/errors.ts"
import { backToComposer } from "../transcript/uploads/refs.ts"
import { type NewSessionStart, dismissTaskToasts, newSession, toast } from "../ui.ts"
import { holdOpening, holdWords } from "../unsent/opening.ts"
import { ATTACHMENTS_KEY, keepDraft, promptDraft } from "./new-session-draft.ts"
import { startError } from "./new-session-machine.tsx"
import { failureShownHere, forgetWords, openedWith, sessionStarting } from "./opening-session.ts"

type Args = Record<string, unknown>

function startedBy(op: string, args: Args, result: unknown): readonly string[] {
  if (args.at) return []
  if (op === "tab.new") return typeof args.taskId === "string" ? [args.taskId] : []
  if (op !== "task.spawn" || !result || typeof result !== "object" || !("taskIds" in result)) return []
  return Array.isArray(result.taskIds) ? result.taskIds.filter((id) => typeof id === "string") : []
}

function failedTab(err: BridgeRequestError): string {
  const { tabId, session } = err.detail ?? {}
  if (typeof tabId === "string") return tabId
  return (typeof session === "string" && session.split("::")[1]) || "tab-1"
}

function resumable(client: BridgeClient, seed?: NewSessionStart) {
  const opened = new Map<string, string>()
  const dead = new Map<string, string>()
  let uncertain = false
  const request = async <T>(op: string, args: Args = {}): Promise<T> => {
    if (seed && newSession.get() !== seed) throw new Error(t("dialog.cancel"))
    const { title, prompt, ...target } = args
    const key = JSON.stringify([op, target])
    const taskId = opened.get(key)
    try {
      if (taskId) {
        if (op !== "task.spawn" && op !== "tab.new") return { taskId } as T
        const tabId = dead.get(key)
        if (tabId) await client.request("term.revive", { taskId, tabId, restartExited: true })
        const at = tabId ? { taskId, tabId } : { taskId }
        const sent = await client.request<{ delivered: boolean }>("tab.send", { ...at, prompt })
        if (!sent.delivered) throw new BridgeRequestError("BAD_RESULT", t("newSession.uncertain"))
        return (op === "tab.new" ? sent : { taskIds: [taskId] }) as T
      }
      const result = await client.request<T>(op, args)
      for (const id of startedBy(op, args, result)) {
        sessionStarting(id)
        if (op === "task.spawn" && typeof prompt === "string") openedWith(id, prompt)
      }
      if (
        (op === "task.openScratch" || op === "task.openCheckout") &&
        result &&
        typeof result === "object" &&
        "taskId" in result &&
        typeof result.taskId === "string"
      )
        opened.set(key, result.taskId)
      return result
    } catch (err) {
      if (err instanceof BridgeRequestError) {
        const id = err.detail?.taskId
        if (
          (op === "task.spawn" || (op === "tab.new" && id === args.taskId)) &&
          prompt &&
          !args.agents &&
          typeof id === "string" &&
          [
            "SESSION_FAILED",
            "NOT_DELIVERED",
            "ENGINE_NOT_RUNNING",
            "ENGINE_LIMIT",
            "ENGINE_ADMISSION_BUSY",
            "ENGINE_ADMISSION_UNAVAILABLE",
          ].includes(err.code)
        ) {
          opened.set(key, id)
          if (startFailureOf(err)) dead.set(key, failedTab(err))
        } else if (
          ((op === "task.spawn" || op === "tab.new") && typeof id === "string") ||
          ["NOT_CONNECTED", "BAD_RESULT", "PARTIAL_FANOUT"].includes(err.code)
        )
          uncertain = true
      }
      throw err
    }
  }
  return { request, uncertain: () => uncertain }
}

export function useSessionAttempt(client: BridgeClient, seed?: NewSessionStart) {
  const [writes] = useState(() => resumable(client, seed))
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, show] = useState<string | null>(null)
  const [failure, setFailure] = useState<StartFailure | undefined>()
  const [retry, setRetry] = useState<{ at?: Date } | null>(null)
  const setError = useCallback((message: string | null) => {
    setRetry(null)
    setFailure(undefined)
    failureShownHere(null)
    show(message)
  }, [])
  useEffect(() => () => failureShownHere(null), [])
  const run = async (start: (at?: Date) => Promise<void>, at?: Date) => {
    if (pending.current || writes.uncertain()) return
    pending.current = true
    setError(null)
    setBusy(true)
    try {
      await start(at)
    } catch (err) {
      show(startError(err))
      const failed = startFailureOf(err)
      setFailure(failed)
      const id = failed && err instanceof BridgeRequestError ? err.detail?.taskId : undefined
      if (typeof id === "string") {
        failureShownHere(id)
        dismissTaskToasts(id, undefined, true)
      }
      if (!writes.uncertain()) setRetry(at ? { at } : {})
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  const blocked = writes.uncertain()
  return {
    run,
    request: writes.request,
    busy,
    blocked,
    error: blocked ? t("newSession.uncertain") : error,
    failure: blocked ? undefined : failure,
    setError,
    retry,
  }
}

export function useLeaveOnOpen(
  model: AppModel,
  seed: NewSessionStart,
  clear: () => void,
  attachmentsKey: string | undefined = seed.retryOf ? undefined : ATTACHMENTS_KEY,
) {
  const typed = useRef<string | null>(null)
  const withFiles = useRef("")
  const keptAttachments = useRef<string | null>(null)
  const opened = useRef<string | null>(null)
  const held = useRef(() => {})
  const hold = (repo: string | undefined, sent: string): void => {
    if (!seed.retryOf) held.current = holdWords(repo, sent)
  }
  const open = (id: string, prompt: string, sent = prompt) => {
    held.current()
    const unmark = model.markOpening(id)
    const arrived = holdOpening(id, sent)
    const release = () => {
      arrived()
      unmark()
    }
    if (!seed.retryOf) {
      typed.current = prompt
      withFiles.current = sent
      opened.current = id
      openedWith(id, sent)
      if (attachmentsKey) {
        try {
          keptAttachments.current = sessionStorage.getItem(attachmentsKey)
        } catch {}
      }
      keepDraft("")
      clear()
      model.selectWhenListed(id)
      if (newSession.get() === seed && model.selection.get().taskId === id) newSession.set(null)
    }
    return release
  }
  const guard =
    (start: (at?: Date) => Promise<void>) =>
    async (at?: Date): Promise<void> => {
      try {
        await start(at)
      } catch (err) {
        if (opened.current) forgetWords(opened.current)
        if (typed.current === null) throw err
        const failed = startFailureOf(err) && err instanceof BridgeRequestError ? err.detail?.taskId : undefined
        if (typeof failed === "string") {
          backToComposer(model, failed, failedTab(err as BridgeRequestError), [{ text: withFiles.current }], {
            after: true,
          })
          void model.refreshTabsNow(failed)
          return
        }
        if (!promptDraft()) keepDraft(typed.current)
        if (attachmentsKey && keptAttachments.current) {
          try {
            const current = sessionStorage.getItem(attachmentsKey)
            if (!current || current === "[]") sessionStorage.setItem(attachmentsKey, keptAttachments.current)
          } catch {}
        }
        if (!(err instanceof UploadFailure)) toast(startError(err), "error")
      } finally {
        held.current()
      }
    }
  return { open, hold, guard, left: () => typed.current !== null }
}
