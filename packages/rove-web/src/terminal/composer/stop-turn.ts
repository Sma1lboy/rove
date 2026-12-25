import { t } from "../../i18n/index.ts"
import type { AppModel } from "../../model.ts"
import { useSelector } from "../../store.ts"
import { headlessLive, liveKey } from "../../transcript/headless-live.ts"
import { stops } from "../../transcript/outbox-store.ts"
import { hasLiveScreen, screenFacts } from "../../transcript/screen-chat.ts"
import { toast } from "../../ui.ts"
import { streamKey } from "../term-contract.ts"
import { choosingWords } from "./ime.ts"
import { draftKey, getDraft, setDraft } from "./term-drafts.ts"

const ESC = "\x1b"
export const ANSWER_MS = 5_000
const RECLAIM_MS = 4_000
const QUIET_MS = 1_200
const STEP_MS = 150

type Wait = (ms: number) => Promise<unknown>
const pause: Wait = (ms) => new Promise((done) => setTimeout(done, ms))

export async function reclaimStopped(
  model: AppModel,
  taskId: string,
  tabId: string,
  wait = pause,
  queued = 0,
): Promise<string | null> {
  if (headlessLive.get()[liveKey(taskId, tabId)]) return null
  const facts = () => screenFacts.get()[`${taskId}/${tabId}`]
  if (!hasLiveScreen(model, taskId, tabId) && !facts()) return null
  const key = (data: string) => model.client.request("term.input", { stream: streamKey(taskId, tabId), data })
  let quiet = 0
  for (let waited = 0; waited < RECLAIM_MS; waited += STEP_MS) {
    await wait(STEP_MS)
    const now = facts()
    if (now?.working && now.queued < queued) return null
    if (!now || now.working) continue
    if (now.draft === "") {
      quiet += STEP_MS
      if (quiet >= QUIET_MS) return null
      continue
    }
    const text = now.draft
    await key(ESC)
    await wait(STEP_MS)
    await key(ESC)
    for (let cleared = 0; cleared < QUIET_MS; cleared += STEP_MS) {
      await wait(STEP_MS)
      if (facts()?.draft === "") return text
    }
    return null
  }
  if (facts()?.working) toast(t("chatbar.stillWorking"), "error")
  return null
}

const squash = (words: string) => words.replace(/\s+/g, "")

export function stopTurn(model: AppModel, taskId: string, tabId: string, sent: string, wait = pause): Promise<void> {
  const at = liveKey(taskId, tabId)
  const going = stops.get()[at]
  if (going) return going
  const queued = screenFacts.get()[`${taskId}/${tabId}`]?.queued ?? 0
  let left: string | null = null
  const run = async () => {
    try {
      const unanswered = Symbol()
      const asked = model.client.request("tab.interrupt", { taskId, tabId })
      if ((await Promise.race([asked, wait(ANSWER_MS).then(() => unanswered)])) === unanswered)
        return toast(t("chatbar.stillWorking"), "error")
      left = await reclaimStopped(model, taskId, tabId, wait, queued)
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "error")
    }
  }
  const stop = run().finally(() => {
    const { [at]: _done, ...rest } = stops.get()
    stops.set(rest)
  })
  stops.set({ ...stops.get(), [at]: stop })
  return stop.then(async () => {
    if (left === null) return
    while (choosingWords()) await wait(STEP_MS)
    const back = squash(left) === squash(sent) ? sent : left
    const box = draftKey(taskId, tabId)
    const typed = getDraft(box)
    setDraft(box, typed.trim() ? `${back}\n${typed}` : back)
  })
}

export const useStopping = (taskId: string, tabId: string): boolean =>
  useSelector(stops, (all) => all[liveKey(taskId, tabId)] !== undefined)
