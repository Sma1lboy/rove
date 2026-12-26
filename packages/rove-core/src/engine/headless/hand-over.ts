import { withHostDelivery } from "../session/delivery-lock.ts"
import {
  type HeadlessControl,
  type HeadlessFollowUpAck,
  headlessControlPath,
  headlessLivePath,
  readHeadlessLive,
  sendHeadlessControl,
} from "./live.ts"

const ANSWER_MS = 10_000
const LOOK_MS = 25

export type HandOver = "taken" | "refused" | "unknown"

export async function followUpAck(
  taskId: string,
  tabId: string,
  control: Extract<HeadlessControl, { op: "send-now" | "cancel-follow-up" }> & { readonly token: string },
  waitMs = ANSWER_MS,
): Promise<HeadlessFollowUpAck | null> {
  const livePath = headlessLivePath(taskId, tabId)
  sendHeadlessControl(headlessControlPath(taskId, tabId), control)
  const until = Date.now() + waitMs
  while (Date.now() < until) {
    const live = readHeadlessLive(livePath)
    if (!live) return null
    const ack = live.followUpAcks?.find((one) => one.token === control.token)
    if (ack) return ack
    await new Promise((resolve) => setTimeout(resolve, LOOK_MS))
  }
  return null
}

export async function handOver(
  taskId: string,
  tabId: string,
  message: Omit<Extract<HeadlessControl, { op: "message" }>, "op"> & { readonly op?: "follow-up" },
  waitMs = ANSWER_MS,
): Promise<HandOver> {
  return withHostDelivery(`${taskId}::${tabId}`, () => deliver(taskId, tabId, message, waitMs))
}

async function deliver(
  taskId: string,
  tabId: string,
  message: Parameters<typeof handOver>[2],
  waitMs: number,
): Promise<HandOver> {
  const path = headlessLivePath(taskId, tabId)
  const answer = (): HandOver | undefined => {
    const live = readHeadlessLive(path)
    if (!live) return "unknown"
    const took = live.took?.find((one) => one.id === message.id)
    return took && (took.refused ? "refused" : "taken")
  }
  const before = answer()
  if (before) return before
  sendHeadlessControl(headlessControlPath(taskId, tabId), { op: "message", ...message })
  const until = Date.now() + waitMs
  while (Date.now() < until) {
    const now = answer()
    if (now) return now
    await new Promise((resolve) => setTimeout(resolve, LOOK_MS))
  }
  return "unknown"
}
