import {
  type HeadlessControl,
  headlessControlPath,
  headlessLivePath,
  readHeadlessLive,
  sendHeadlessControl,
} from "./live.ts"

const ANSWER_MS = 10_000
const LOOK_MS = 25

export type HandOver = "taken" | "refused" | "unknown"

export async function handOver(
  taskId: string,
  tabId: string,
  message: Omit<Extract<HeadlessControl, { op: "message" }>, "op"> & { readonly op?: "follow-up" },
  waitMs = ANSWER_MS,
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
