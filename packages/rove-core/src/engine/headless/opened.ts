import { headlessLivePath, headlessPid, lastHeadless, readHeadlessLive } from "./live.ts"

const OPEN_MS = 45_000
const NAMED_MS = 3_000
const LOOK_MS = 100

export async function openedConversation(
  taskId: string,
  tabId: string,
  asked: string,
  before: number | undefined,
  { openMs = OPEN_MS, namedMs = NAMED_MS }: { readonly openMs?: number; readonly namedMs?: number } = {},
): Promise<string> {
  const path = headlessLivePath(taskId, tabId)
  const until = Date.now() + openMs
  let ready = 0
  while (Date.now() < until) {
    const live = readHeadlessLive(path)
    if (live?.sessionId) return live.sessionId
    if (live) {
      ready ||= Date.now()
      if (Date.now() - ready >= namedMs) return asked
    } else if (headlessPid(path) === null) {
      const ended = lastHeadless(path)
      if (ended?.error && ended.pid !== before) throw new Error(ended.error)
      if (ready) throw new Error("the engine stopped as it started")
    }
    await new Promise((resolve) => setTimeout(resolve, LOOK_MS))
  }
  throw new Error("the engine did not open the conversation in time")
}
