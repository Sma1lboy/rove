import { botTab, isBot } from "../bots/bots.ts"
import { t } from "../i18n/index.ts"
import { PART_BYTES, putAttachment } from "../kanban/kanban-attach.ts"
import { isTouch } from "../keys/key-hints.ts"
import type { AppModel } from "../model.ts"
import { narrowView } from "../panels/panel-layout.ts"
import { isNarrow } from "../shell/layout.ts"
import { appendQuote, draftKey, insertDraft } from "../terminal/composer/term-drafts.ts"
import { streamKey } from "../terminal/term-contract.ts"
import { termFor } from "../terminal/term-control.ts"
import { hasParked, liveHandle } from "../terminal/term-pool.ts"
import { isChatMode } from "../transcript/chat-mode.ts"
import { sendPlain } from "../transcript/outbox-store.ts"
import { activeStream, toast } from "../ui.ts"
import { focusDesktopRenderer } from "./desktop-browser.ts"

export interface SessionTarget {
  readonly kind: "composer" | "terminal"
  readonly stream: string
  readonly tabId: string
  readonly term: {
    paste(text: string, opts?: { readonly inline?: boolean }): void
    focus(): void
    submit?(): void
  }
}

function mountedComposerTab(taskId: string): string | null {
  if (typeof document === "undefined") return null
  const prefix = `${taskId}/`
  for (const el of document.querySelectorAll<HTMLElement>("[data-composer]")) {
    const key = el.dataset.composer
    if (key?.startsWith(prefix) && getComputedStyle(el).display !== "none") return key.slice(prefix.length)
  }
  return null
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
  if (isBot(task)) return botTab(tabs)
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

export function sessionShown(taskId: string, tabId: string): boolean {
  return isChatMode(taskId) || mountedComposerTab(taskId) !== null || termFor(streamKey(taskId, tabId)) !== undefined
}

const terminalBehindPage = (): boolean =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  isNarrow() &&
  narrowView.get() !== "terminal"

async function typeBehindPage({ client }: AppModel, taskId: string, tabId: string, data: string): Promise<void> {
  const stream = streamKey(taskId, tabId)
  const kept = termFor(stream) !== undefined || hasParked(client, taskId, tabId)
  try {
    await client.request("term.attach", { taskId, tabId })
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
  const mountedTab = mountedComposerTab(taskId)
  const tabId = resolveTaskTabId(model, taskId, opts?.tabId)
  const engine = model.tabs?.get()?.[taskId]?.some((tab) => tab.id === tabId && tab.kind === "engine")
  if (mountedTab || ((isChatMode(taskId) || (isTouch() && engine)) && tabId)) {
    return composerTarget(taskId, mountedTab ?? (tabId as string))
  }
  const stream = tabId ? streamKey(taskId, tabId) : null
  if (stream && tabId) {
    if (terminalBehindPage()) {
      const type = (data: string) => void typeBehindPage(model, taskId, tabId, data)
      return {
        kind: "terminal",
        stream,
        tabId,
        term: { paste: (text) => type(`\x1b[200~${text}\x1b[201~`), submit: () => type("\r"), focus: () => {} },
      }
    }
    const control = termFor(stream)
    if (control) {
      return {
        kind: "terminal",
        stream,
        tabId,
        term: {
          paste: (text: string) => control.paste(text),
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
          paste: (text: string) => handle.term.paste(text),
          submit: () => handle.term.paste("\r"),
          focus: () => {
            focusDesktopRenderer()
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
): Promise<boolean> {
  const target = sessionTarget(model, taskId, payload.tabId ? { tabId: payload.tabId } : undefined)
  if (!target) return false
  if (payload.submit && target.kind === "composer" && payload.text && !payload.files?.length) {
    await sendPlain(model.client, { taskId, tabId: target.tabId, aside: true }, payload.text)
    target.term.focus()
    return true
  }
  if (payload.text) target.term.paste(payload.text, { inline: payload.inline })
  for (const file of payload.files ?? []) {
    if (file.size > PART_BYTES) toast(t("layout.dropUploading", { name: file.name }))
    try {
      target.term.paste(`${await putAttachment(model.client, file, taskId)} `, { inline: payload.inline })
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error")
    }
  }
  if (payload.submit) target.term.submit?.()
  target.term.focus()
  return true
}
