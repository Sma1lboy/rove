import { BridgeRequestError } from "../../bridge.ts"
import { t } from "../../i18n/index.ts"
import { everyRow, rowOf } from "../../lib/every-row.ts"
import { requestErrorText } from "../../lib/request-error.ts"
import type { AppModel } from "../../model.ts"
import { NEW_SESSION_DRAFT, appendQuote, draftKey, getDraft, setDraft } from "../../terminal/composer/term-drafts.ts"
import { type StartFailure, failureLine, startFailureOf } from "../../terminal/failure/engine-failure.tsx"
import { liveKey } from "../../transcript/headless-live.ts"
import { leaveUnsent, outbox } from "../../transcript/outbox-store.ts"
import { ATTACH, boxAt, restoreInto } from "../../transcript/uploads/boxes.ts"
import { backToComposer, splitRefs } from "../../transcript/uploads/refs.ts"
import { dismissTaskToasts, openNewSessionFrom } from "../../ui.ts"
import { holdWords } from "../../unsent/opening.ts"
import { ATTACHMENTS_KEY, keepPlace, promptDraft } from "../new-session-draft.ts"
import { startError } from "../new-session-machine.tsx"
import { forgetWords, openedWith, openingWith, sessionStarting } from "../opening-session.ts"
import { FIRST_TAB, type Start, asStart, closeGates, firstTab, openGates, starts } from "./starting.ts"

const LOOK_MS = 1000
const UNSEEN_MS = 8_000
const NO_TAB_MS = 180_000
const NO_AGENT_MS = 600_000
const letGo = new Map<string, () => void>()
const tries = new Map<string, () => Promise<void>>()

const cutOff = (err: unknown): boolean => err instanceof BridgeRequestError && err.detail?.sent === true

function change(id: string, next: Partial<Start> | null): void {
  const { [id]: now, ...rest } = starts.get()
  if (now) starts.set(next ? { ...rest, [id]: { ...now, ...next } } : rest)
}

function stand(model: AppModel, id: string, start: Start): void {
  closeGates(id)
  sessionStarting(id, start.at)
  openingWith(id, start.words)
  letGo.get(id)?.()
  letGo.set(id, holdWords(id, start.back.repo, start.words))
  model.standIn(start.row, firstTab(start.row))
}

export function beginStart(model: AppModel, start: Start, again?: () => Promise<void>): void {
  const { id } = start.row
  starts.set({ ...starts.get(), [id]: start })
  if (again) tries.set(id, again)
  stand(model, id, start)
}

function end(id: string): void {
  change(id, null)
  tries.delete(id)
  letGo.get(id)?.()
  letGo.delete(id)
}

function moveChat(id: string, real: string): void {
  const [from, to] = [draftKey(id, FIRST_TAB), draftKey(real, FIRST_TAB)]
  const typed = getDraft(from)
  if (typed) setDraft(to, typed)
  setDraft(from, "")
  const files = boxAt(`${ATTACH}${from}`).list.get()
  if (files.length > 0) boxAt(`${ATTACH}${to}`).update((now) => [...now, ...files])
  const { [liveKey(id, FIRST_TAB)]: sent, ...rest } = outbox.get()
  if (sent) outbox.set({ ...rest, [liveKey(real, FIRST_TAB)]: sent })
}

export function settleStart(model: AppModel, id: string, real = id): void {
  const start = starts.get()[id]
  if (!start) return
  end(id)
  sessionStarting(real, start.at)
  openedWith(real, start.words)
  if (real === id) {
    openGates(id, id)
    model.standOut(id, true)
    return
  }
  moveChat(id, real)
  openGates(id, real)
  const arrived = () => {
    if (!everyRow(model).some((row) => row.id === real)) return
    for (const off of offs) off()
    if (model.selection.get().taskId === id) model.select(real)
    model.standOut(id, false)
  }
  const offs = [model.tasks.subscribe(arrived), model.remote.subscribe(arrived)]
  arrived()
}

function agentOf(model: AppModel, id: string): "up" | "waits" | StartFailure {
  const tab = model.hasFirstTab(id) ? model.tabs.get()[id]?.find((row) => row.id === FIRST_TAB) : undefined
  if (tab?.exit?.failure && !tab.engineAlive) return tab.exit.failure
  const working = rowOf(model, id)?.tabStatus?.[FIRST_TAB]?.kind === "running"
  return tab && (tab.engineAlive !== false || tab.exit || working) ? "up" : "waits"
}

export async function arriveStart(model: AppModel, id: string, real = id): Promise<void> {
  if (real !== id) {
    settleStart(model, id, real)
    return
  }
  await model.refreshTabsNow(id)
  watchStart(model, id, true)
}

export function dropStart(model: AppModel, id: string): void {
  end(id)
  forgetWords(id)
  model.standOut(id, model.serves(id))
}

export function editStart(model: AppModel, id: string): void {
  const start = starts.get()[id]
  if (!start) return
  const said = splitRefs({ text: start.words })
  dropStart(model, id)
  if (start.back.retryOf) {
    openNewSessionFrom({ ...start.back, prompt: start.words })
    return
  }
  if (!promptDraft().includes(said.text.trim())) appendQuote(NEW_SESSION_DRAFT, said.text)
  restoreInto(model, boxAt(ATTACHMENTS_KEY), said.files)
  keepPlace(start.place ?? null)
  openNewSessionFrom(start.back)
}

export async function failStart(model: AppModel, id: string, err: unknown): Promise<void> {
  const start = starts.get()[id]
  if (!start) return
  if (cutOff(err)) {
    watchStart(model, id)
    return
  }
  if (model.serves(id)) await model.refreshTabsNow(id)
  if (!model.hasFirstTab(id)) {
    change(id, { error: startError(err) })
    return
  }
  settleStart(model, id)
  forgetWords(id)
  const words = { text: start.words }
  if (startFailureOf(err)) backToComposer(model, id, FIRST_TAB, [words], { after: true })
  else leaveUnsent(id, FIRST_TAB, { ...words, at: start.at, failed: requestErrorText(err) })
  dismissTaskToasts(id, undefined, true)
}

export const canStartAgain = (model: AppModel, id: string): boolean => tries.has(id) || model.serves(id)

export async function startAgain(model: AppModel, id: string): Promise<void> {
  const start = starts.get()[id]
  if (!start) return
  change(id, { error: undefined, at: Date.now() })
  sessionStarting(id)
  if (!model.serves(id)) return tries.get(id)?.()
  const engine = start.row.engine?.id
  const args = { taskId: id, kind: "engine", prompt: start.words, ...(engine ? { engine } : {}) }
  try {
    /* act-ok: 2 the sent message is the placeholder */
    await asStart(() => model.client.request("tab.new", args))
    await arriveStart(model, id)
  } catch (err) {
    await failStart(model, id, err)
  }
}

export function watchStart(model: AppModel, id: string, arrived = false): void {
  let open = 0
  let listed = false
  const offs: (() => void)[] = []
  const stop = () => {
    clearInterval(timer)
    for (const off of offs.splice(0)) off()
  }
  const over = (): boolean => {
    const start = starts.get()[id]
    if (start && !start.error) {
      const agent = agentOf(model, id)
      if (agent === "up" || Date.now() - start.at > NO_AGENT_MS) settleStart(model, id)
      else if (agent === "waits") return false
      else void failStart(model, id, new BridgeRequestError("SESSION_FAILED", failureLine(agent), { failure: agent }))
    }
    stop()
    return true
  }
  const look = () => {
    if (over()) return
    const serves = model.serves(id)
    if (arrived && listed && !serves) {
      dropStart(model, id)
      stop()
      return
    }
    listed ||= serves
    if (arrived || model.hasFirstTab(id)) void model.refreshTabsNow(id)
    if (model.hasFirstTab(id)) return
    if (!model.hasLiveTasks() || model.client.conn.get().state !== "open") {
      open = 0
      return
    }
    open += LOOK_MS
    if (open > (serves ? NO_TAB_MS : UNSEEN_MS)) change(id, { error: t("chatbar.notArrived") })
  }
  const timer = setInterval(look, LOOK_MS)
  const soon = () => queueMicrotask(() => offs.length > 0 && over())
  offs.push(model.tabs.subscribe(soon), model.tasks.subscribe(soon))
  look()
}

export function resumeStarts(model: AppModel): void {
  for (const [id, start] of Object.entries(starts.get())) {
    stand(model, id, start)
    if (!start.error) watchStart(model, id)
  }
}
