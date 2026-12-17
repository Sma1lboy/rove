import { botTab, isBot } from "../bots/bots.ts"
import { t } from "../i18n/index.ts"
import { PART_BYTES, putAttachment } from "../kanban/kanban-attach.ts"
import type { AppModel } from "../model.ts"
import { appendQuote, draftKey } from "../terminal/composer/term-drafts.ts"
import { streamKey } from "../terminal/term-contract.ts"
import { termFor } from "../terminal/term-control.ts"
import { liveHandle } from "../terminal/term-pool.ts"
import { isChatMode } from "../transcript/chat-mode.ts"
import { activeStream, toast } from "../ui.ts"
import { focusDesktopRenderer } from "./desktop-browser.ts"

export interface SessionTarget {
  readonly kind: "composer" | "terminal"
  readonly stream: string
  readonly term: {
    paste(text: string): void
    focus(): void
  }
}

function mountedComposerTab(taskId: string): string | null {
  if (typeof document === "undefined") return null
  const prefix = `${taskId}/`
  for (const el of document.querySelectorAll<HTMLElement>("[data-composer]")) {
    const key = el.dataset.composer
    if (key?.startsWith(prefix)) return key.slice(prefix.length)
  }
  return null
}

function resolveTaskTabId(model: AppModel, taskId: string): string | null {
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
    term: {
      paste: (text: string) => {
        appendQuote(key, text)
        focusField()
      },
      focus: focusField,
    },
  }
}

export function sessionTarget(model: AppModel, taskId: string): SessionTarget | null {
  const mountedTab = mountedComposerTab(taskId)
  const tabId = resolveTaskTabId(model, taskId)
  if (mountedTab || (isChatMode(taskId) && tabId)) {
    return composerTarget(taskId, mountedTab ?? (tabId as string))
  }
  const stream = tabId ? streamKey(taskId, tabId) : null
  if (stream) {
    const control = termFor(stream)
    if (control) {
      return {
        kind: "terminal",
        stream,
        term: {
          paste: (text: string) => control.paste(text),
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
        term: {
          paste: (text: string) => handle.term.paste(text),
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
  payload: { readonly text?: string; readonly files?: readonly File[] },
): Promise<boolean> {
  const target = sessionTarget(model, taskId)
  if (!target) return false
  if (payload.text) target.term.paste(payload.text)
  for (const file of payload.files ?? []) {
    if (file.size > PART_BYTES) toast(t("layout.dropUploading", { name: file.name }))
    try {
      target.term.paste(`${await putAttachment(model.client, file, taskId)} `)
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error")
    }
  }
  target.term.focus()
  return true
}
