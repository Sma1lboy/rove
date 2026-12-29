import type { BotLook } from "@sma1lboy/rove-core/bots/look.ts"
import { type BridgeClient, BridgeRequestError } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { draftKey } from "../terminal/composer/term-drafts.ts"
import { streamHeld } from "../terminal/stream/stream-hold.ts"
import { streamKey } from "../terminal/term-contract.ts"
import { termFor } from "../terminal/term-control.ts"
import { hasParked } from "../terminal/term-pool.ts"
import { liveKey } from "../transcript/headless-live.ts"
import { outbox, unanswered } from "../transcript/outbox-store.ts"
import { closeDialogWithoutRestore, page, toast } from "../ui.ts"
import { sendFromBox } from "../unsent/box.ts"
import { PEEK_LINES, type TerminalReply, tailOf } from "./inbox.ts"

export async function readTail(client: BridgeClient, taskId: string, tabId: string): Promise<string[]> {
  return tailOf(
    await client.request<TerminalReply>("output.read", { taskId, tab: tabId, source: "terminal", limit: PEEK_LINES }),
  )
}

export const SHOW_PICK_MS = 300

export const gateDraftKey = (gateId: string): string => `gate/${gateId}`

interface SendReply {
  readonly delivered: boolean
  readonly reason?: string
}

export async function sendReply(
  model: AppModel,
  taskId: string,
  tabId: string,
  prompt: string,
  box = draftKey(taskId, tabId),
): Promise<"sent" | "unsure" | null> {
  try {
    /* act-ok: 3 peek send has busy */
    const res = await sendFromBox<SendReply>(model.client, box, "tab.send", {
      taskId,
      tabId,
      prompt,
      aside: true,
    })
    if (!res.delivered) {
      toast(t("layout.composerNotSent", { reason: res.reason ?? "" }), "error")
      return null
    }
    const left = outbox.get()[liveKey(taskId, tabId)]?.some((item) => unanswered(item) && item.text === prompt)
    if (!left) return "sent"
    const run = () => {
      closeDialogWithoutRestore()
      page.set(null)
      model.select(taskId, tabId)
    }
    toast(t("chatbar.leftUnsent"), "error", { label: t("chatbar.leftOpen"), run, taskId, tabId })
    return "unsure"
  } catch (err) {
    const code = err instanceof BridgeRequestError ? err.code : undefined
    toast(
      code === "UNKNOWN_OP"
        ? t("layout.composerOldBridge")
        : code === "AWAITING_PERMISSION"
          ? t("layout.composerAtMenu")
          : err instanceof Error
            ? err.message
            : String(err),
      "error",
    )
    return null
  }
}

export async function pressKeys(model: AppModel, taskId: string, tabId: string, data: string): Promise<boolean> {
  const { client } = model
  const stream = streamKey(taskId, tabId)
  const borrowed = termFor(stream) !== undefined || hasParked(client, taskId, tabId) || streamHeld(client, stream)
  try {
    if (!borrowed) await client.request("term.attach", { taskId, tabId })
    await client.request("term.input", { stream, data })
    return true
  } catch (err) {
    toast(err instanceof Error ? err.message : String(err), "error")
    return false
  } finally {
    if (!borrowed) await client.request("term.detach", { stream }).catch(() => {})
  }
}

export async function answerGate(
  model: AppModel,
  gateId: string,
  answer: ({ readonly option: string } | { readonly text: string }) & { readonly look?: BotLook },
): Promise<boolean> {
  try {
    /* act-ok: 3 peek answer has busy */
    const res = await model.client.request<{ delivered: boolean; pending?: boolean }>("gate.answer", {
      gateId,
      ...answer,
      background: true,
    })
    if (!res.delivered && !res.pending) toast(t("inbox.gateKept"))
    return true
  } catch (err) {
    toast(err instanceof Error ? err.message : String(err), "error")
    return false
  }
}

export async function resendGate(model: AppModel, gateId: string): Promise<void> {
  try {
    /* act-ok: 3 peek resend has busy */
    await model.client.request("gate.resend", { gateId })
  } catch (err) {
    toast(err instanceof Error ? err.message : String(err), "error")
  }
}
