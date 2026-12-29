import { tabShown } from "../blocks/block-state.ts"
import { botTab, chatsAsBot } from "../bots/bots.ts"
import { t } from "../i18n/index.ts"
import { isTouch } from "../keys/key-hints.ts"
import { everyRow } from "../lib/every-row.ts"
import type { AppModel } from "../model.ts"
import { narrowView } from "../panels/panel-layout.ts"
import { isNarrow } from "../shell/layout.ts"
import { tabAtMenu } from "../split/tab-at-menu.ts"
import { appendQuote, draftKey, insertDraft } from "../terminal/composer/term-drafts.ts"
import { pasteToAgent } from "../terminal/composer/term-quote.ts"
import { streamHeld } from "../terminal/stream/stream-hold.ts"
import { streamKey } from "../terminal/term-contract.ts"
import { termFor } from "../terminal/term-control.ts"
import { hasParked, liveHandle } from "../terminal/term-pool.ts"
import { sendPlain } from "../transcript/outbox-store.ts"
import { uploadsInto } from "../transcript/uploads/attach.ts"
import { ATTACH, boxAt } from "../transcript/uploads/boxes.ts"
import { PART_BYTES, putAttachment } from "../transcript/uploads/engine.ts"
import { activeStream, toast } from "../ui.ts"
import { focusDesktopRenderer } from "./desktop-browser.ts"

interface Target {
  readonly stream: string
  readonly tabId: string
}

export type SessionTarget =
  | (Target & {
      readonly kind: "composer"
      readonly term: { paste(text: string, opts?: { readonly inline?: boolean }): void; focus(): void }
    })
  | (Target & { readonly kind: "terminal"; readonly term: { submit(): void; focus(): void } })

export type Delivered = "sent" | "refused" | "none"

function mountedComposerTab(taskId: string, prefer?: string | null): string | null {
  if (typeof document === "undefined") return null
  const prefix = `${taskId}/`
  const shown: string[] = []
  for (const el of document.querySelectorAll<HTMLElement>("[data-composer]")) {
    const key = el.dataset.composer
    if (!key?.startsWith(prefix) || el.closest("[aria-hidden='true']")) continue
    if (getComputedStyle(el).display !== "none") shown.push(key.slice(prefix.length))
  }
  return prefer && shown.includes(prefer) ? prefer : (shown[0] ?? null)
}

export function resolveTaskTabId(model: AppModel, taskId: string, preferredTabId?: string): string | null {
  if (preferredTabId) return preferredTabId
  const stream = activeStream.get()
  const prefix = `${taskId}::`
  if (stream?.startsWith(prefix)) return stream.slice(prefix.length)
  const sel = model.selection?.get()
  if (sel?.taskId === taskId && sel.tabId) return sel.tabId
  const tabs = model.tabs?.get()?.[taskId] ?? []
  const engine = tabs.find((tab) => tab.kind === "engine")
  if (engine) return engine.id
  const task = model.tasks?.get()?.tasks.find((row) => row.id === taskId)
  if (chatsAsBot(task)) return botTab(tabs)
  return tabs[0]?.id ?? null
}

function composerTarget(taskId: string, tabId: string): SessionTarget {
  const key = draftKey(taskId, tabId)
  const focusField = () => {
    focusDesktopRenderer()
    if (typeof document === "undefined") return
    const selector =
      typeof CSS !== "undefined" && typeof CSS.escape === "function"
        ? `[data-composer="${CSS.escape(key)}"] textarea`
        : `[data-composer="${key}"] textarea`
    const field = document.querySelector<HTMLTextAreaElement>(selector)
    if (!field) return
    const run = () => {
      field.focus()
      field.setSelectionRange(field.value.length, field.value.length)
    }
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(run)
    else run()
  }
  return {
    kind: "composer",
    stream: streamKey(taskId, tabId),
    tabId,
    term: {
      paste: (text: string, opts?: { readonly inline?: boolean }) => {
        if (opts?.inline) insertDraft(key, text)
        else appendQuote(key, text)
        focusField()
      },
      focus: focusField,
    },
  }
}

const chatFaces = (taskId: string, tabId: string): boolean => !isNarrow() && tabShown(taskId, `chat:${tabId}`)

export function sessionShown(taskId: string, tabId: string): boolean {
  return (
    chatFaces(taskId, tabId) || mountedComposerTab(taskId) !== null || termFor(streamKey(taskId, tabId)) !== undefined
  )
}

const terminalBehindPage = (): boolean =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  isNarrow() &&
  narrowView.get() !== "terminal"

async function typeBehindPage({ client }: AppModel, taskId: string, tabId: string, data: string): Promise<void> {
  const stream = streamKey(taskId, tabId)
  const held = streamHeld(client, stream)
  const kept = held || termFor(stream) !== undefined || hasParked(client, taskId, tabId)
  try {
    if (!held) await client.request("term.attach", { taskId, tabId })
    await client.request("term.input", { stream, data })
  } catch (err) {
    toast(err instanceof Error ? err.message : String(err), "error")
  } finally {
    if (!kept) await client.request("term.detach", { stream }).catch(() => {})
  }
}

export function sessionTarget(
  model: AppModel,
  taskId: string,
  opts?: { readonly tabId?: string },
): SessionTarget | null {
  const tabId = resolveTaskTabId(model, taskId, opts?.tabId)
  const mountedTab = mountedComposerTab(taskId, tabId)
  const row = model.tabs?.get()?.[taskId]?.find((tab) => tab.id === tabId && tab.kind === "engine")
  const chat = !!tabId && !!row && row.engineAlive !== false && chatFaces(taskId, tabId)
  if (mountedTab || ((chat || (isTouch() && !!row)) && tabId)) {
    return composerTarget(taskId, mountedTab ?? (tabId as string))
  }
  const stream = tabId ? streamKey(taskId, tabId) : null
  if (stream && tabId) {
    if (terminalBehindPage()) {
      return {
        kind: "terminal",
        stream,
        tabId,
        term: { submit: () => void typeBehindPage(model, taskId, tabId, "\r"), focus: () => {} },
      }
    }
    const control = termFor(stream)
    if (control) {
      return {
        kind: "terminal",
        stream,
        tabId,
        term: {
          submit: () => control.input("\r"),
          focus: () => {
            focusDesktopRenderer()
            control.focus()
          },
        },
      }
    }
    const handle = liveHandle(model.client, stream)
    if (handle) {
      return {
        kind: "terminal",
        stream,
        tabId,
        term: {
          submit: () => handle.term.paste("\r"),
          focus: () => {
            focusDesktopRenderer()
            handle.scrollToBottom()
            handle.term.focus()
          },
        },
      }
    }
  }
  return tabId ? composerTarget(taskId, tabId) : null
}

export async function deliverToSession(
  model: AppModel,
  taskId: string,
  payload: {
    readonly text?: string
    readonly files?: readonly File[]
    readonly inline?: boolean
    readonly submit?: boolean
    readonly tabId?: string
  },
): Promise<Delivered> {
  const target = sessionTarget(model, taskId, payload.tabId ? { tabId: payload.tabId } : undefined)
  if (!target) return "none"
  if (payload.submit && target.kind === "composer" && payload.text && !payload.files?.length) {
    await sendPlain(model.client, { taskId, tabId: target.tabId, aside: true }, payload.text)
    target.term.focus()
    return "sent"
  }
  const held: string[] = []
  const put = (text: string) => {
    if (target.kind === "composer") target.term.paste(text, { inline: payload.inline })
    else held.push(text)
  }
  if (payload.text) put(payload.text)
  const files = payload.files ?? []
  if (target.kind === "composer") {
    const box = boxAt(`${ATTACH}${draftKey(taskId, target.tabId)}`)
    uploadsInto(model.client, box, taskId).attach(files)
  }
  for (const file of target.kind === "terminal" ? files : []) {
    if (file.size > PART_BYTES) toast(t("layout.dropUploading", { name: file.name }))
    try {
      held.push(`${await putAttachment(model.client, file, taskId)} `)
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error")
    }
  }
  if (target.kind === "terminal") {
    if (held.length > 0) {
      const [tabId = target.tabId, leafId] = target.tabId.split("::")
      const row = everyRow(model).find((task) => task.id === taskId)
      const pane = { taskId, tabId, ...(leafId ? { leafId } : {}) }
      if (!(await pasteToAgent(model.client, pane, held.join(""), tabAtMenu(row, tabId, leafId)))) return "refused"
    }
    if (payload.submit) target.term.submit()
  }
  target.term.focus()
  return "sent"
}
