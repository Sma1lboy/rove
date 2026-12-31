import { t } from "../../i18n/index.ts"
import type { AppModel } from "../../model.ts"
import { useSelector } from "../../store.ts"
import { headlessLive, liveKey } from "../../transcript/headless-live.ts"
import { leaveUnsent, lost, stops } from "../../transcript/outbox-store.ts"
import { type ScreenFacts, hasLiveScreen, screenFacts } from "../../transcript/screen-chat.ts"
import { backToComposer, splitRefs } from "../../transcript/uploads/refs.ts"
import { toast } from "../../ui.ts"
import { dropSend, onceKey, recordSend } from "../../unsent/log.ts"
import { cutMidway, lineBack } from "../../unsent/take-back.ts"
import { streamKey } from "../term-contract.ts"
import { choosingWords } from "./ime.ts"

const ESC = "\x1b"
export const ANSWER_MS = 5_000
const RECLAIM_MS = 4_000
const QUIET_MS = 1_200
const STEP_MS = 150

type Wait = (ms: number) => Promise<unknown>
const pause: Wait = (ms) => new Promise((done) => setTimeout(done, ms))

const afterCut = (model: AppModel) => async (err: unknown) => {
  if (!cutMidway(err)) throw err
  await lineBack(model)
  return true
}

export async function reclaimStopped(
  model: AppModel,
  taskId: string,
  tabId: string,
  wait = pause,
  queued = 0,
  onText = (_text: string): void => {},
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
    onText(text)
    const press = async () => {
      await key(ESC)
      await wait(STEP_MS)
      await key(ESC)
      return false
    }
    for (;;) {
      const cut = await press().catch(afterCut(model))
      let seen: ScreenFacts | undefined
      if (cut) {
        const { [`${taskId}/${tabId}`]: _before, ...rest } = screenFacts.get()
        screenFacts.set(rest)
      }
      for (let looked = 0; looked < (cut ? RECLAIM_MS : QUIET_MS); looked += STEP_MS) {
        await wait(STEP_MS)
        seen = facts()
        if (seen?.draft === "" && !seen.working) return text
        if (cut && seen) break
      }
      if (!cut) return null
      if (!seen || seen.working || seen.draft !== text) throw new Error(t("connect.lostMidway"))
    }
  }
  if (facts()?.working) toast(t("chatbar.stillWorking"), "error")
  return null
}

const squash = (words: string) => words.replace(/\s+/g, "")
const ENGINE_IMAGE = /\[Image #\d+\]/g

export const lastSent = new Map<string, string>()

function sameWords(left: string, sent: string): boolean {
  if (squash(left) === squash(sent)) return true
  return (
    left.search(ENGINE_IMAGE) >= 0 && squash(left.replace(ENGINE_IMAGE, "")) === squash(splitRefs({ text: sent }).text)
  )
}

export function stopTurn(model: AppModel, taskId: string, tabId: string, sent: string, wait = pause): Promise<void> {
  const at = liveKey(taskId, tabId)
  const going = stops.get()[at]
  if (going) return going
  const queued = screenFacts.get()[`${taskId}/${tabId}`]?.queued ?? 0
  let left: string | null = null
  let kept: { readonly once: string; readonly text: string } | undefined
  const keep = (text: string) => {
    kept = { once: onceKey(), text: sameWords(text, sent) ? sent : text }
    recordSend({
      once: kept.once,
      at: Date.now(),
      op: "tab.send",
      args: { taskId, tabId, prompt: kept.text },
    })
  }
  const run = async () => {
    try {
      const unanswered = Symbol()
      /* act-ok: 3 stop shows stopping state */
      const asked = model.client.request("tab.interrupt", { taskId, tabId }).catch(afterCut(model))
      if ((await Promise.race([asked, wait(ANSWER_MS).then(() => unanswered)])) === unanswered)
        return toast(t("chatbar.stillWorking"), "error")
      left = await reclaimStopped(model, taskId, tabId, wait, queued, keep)
    } catch (e) {
      if (kept)
        lost.add(
          leaveUnsent(taskId, tabId, {
            text: kept.text,
            at: Date.now(),
            once: onceKey(),
            failed: { unconfirmed: true },
          }),
        )
      toast(e instanceof Error ? e.message : String(e), "error")
    }
  }
  const stop = run().finally(() => {
    const { [at]: _done, ...rest } = stops.get()
    stops.set(rest)
  })
  stops.set({ ...stops.get(), [at]: stop })
  return stop.then(async () => {
    if (left !== null && kept) {
      while (choosingWords()) await wait(STEP_MS)
      backToComposer(model, taskId, tabId, [{ text: kept.text }])
    }
    if (kept) dropSend(kept.once)
  })
}

export const useStopping = (taskId: string, tabId: string): boolean =>
  useSelector(stops, (all) => all[liveKey(taskId, tabId)] !== undefined)
