import { useRef, useState } from "react"
import type { AppModel } from "../../model.ts"
import { headlessLive, liveKey } from "../../transcript/headless-live.ts"
import { hasLiveScreen, screenFacts } from "../../transcript/screen-chat.ts"
import { toast } from "../../ui.ts"
import { streamKey } from "../term-contract.ts"
import { getDraft, leftAfterSend, setDraft } from "./term-drafts.ts"

const ESC = "\x1b"
const RECLAIM_MS = 4_000
const QUIET_MS = 1_200
const STEP_MS = 150
const pause = (ms: number) => new Promise((done) => window.setTimeout(done, ms))

export async function reclaimStopped(model: AppModel, taskId: string, tabId: string): Promise<string | null> {
  if (headlessLive.get()[liveKey(taskId, tabId)]) return null
  const facts = () => screenFacts.get()[`${taskId}/${tabId}`]
  if (!hasLiveScreen(model, taskId, tabId) && !facts()) return null
  const key = (data: string) => model.client.request("term.input", { stream: streamKey(taskId, tabId), data })
  let quiet = 0
  for (let waited = 0; waited < RECLAIM_MS; waited += STEP_MS) {
    await pause(STEP_MS)
    const now = facts()
    if (!now || now.working) continue
    if (now.draft === "") {
      quiet += STEP_MS
      if (quiet >= QUIET_MS) return null
      continue
    }
    const text = now.draft
    await key(ESC)
    await pause(STEP_MS)
    await key(ESC)
    for (let cleared = 0; cleared < QUIET_MS; cleared += STEP_MS) {
      await pause(STEP_MS)
      if (facts()?.draft === "") return text
    }
    return null
  }
  return null
}

const squash = (words: string) => words.replace(/\s+/g, "")

export function boxAfterSend(now: string, sent: string, above: string): string {
  if (!above || !now.startsWith(above)) return leftAfterSend(now, sent)
  return [above.trimEnd(), leftAfterSend(now.slice(above.length), sent)].filter(Boolean).join("\n")
}

export function useStop(model: AppModel, taskId: string, tabId: string, key: string) {
  const [stopping, setStopping] = useState(false)
  const sent = useRef("")
  const settled = useRef<Promise<string>>(Promise.resolve(""))
  const run = async () => {
    try {
      await model.client.request("tab.interrupt", { taskId, tabId })
      const left = await reclaimStopped(model, taskId, tabId)
      if (left === null) return ""
      const back = squash(left) === squash(sent.current) ? sent.current : left
      const typed = getDraft(key)
      const above = typed.trim() ? `${back}\n` : ""
      setDraft(key, above ? above + typed : back)
      return above
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "error")
      return ""
    } finally {
      setStopping(false)
    }
  }
  const stop = () => {
    setStopping(true)
    settled.current = run()
  }
  return { stopping, stop, sent, settled }
}
