import { en as autoEn, zh as autoZh } from "@sma1lboy/rove-core/i18n/messages/automations.ts"
import { en as commonEn, zh as commonZh } from "@sma1lboy/rove-core/i18n/messages/common.ts"
import { en as kanbanEn, zh as kanbanZh } from "@sma1lboy/rove-core/i18n/messages/kanban.ts"
import { en as tasksEn, zh as tasksZh } from "@sma1lboy/rove-core/i18n/messages/tasks.ts"
import { en as itemsEn, zh as itemsZh } from "@sma1lboy/rove-core/i18n/messages/workItems.ts"
import { useCallback, useEffect, useRef, useState } from "react"
import { isBot } from "../bots/bots.ts"
import { useLocale } from "../i18n/index.ts"
import { everyVisible } from "../lib/every-visible.ts"
import type { AppModel } from "../model.ts"
import { pathParts } from "../rail/rail-labels.ts"
import { isNoProject } from "../rail/rail.ts"
import { useStore } from "../store.ts"
import { TERMINAL } from "../terminal/xterm/term-focus.ts"
import { dialog, menu, page } from "../ui.ts"

export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)
export const capitalOr = <T>(text: T): T => (typeof text === "string" ? (capital(text) as T) : text)

const cased = new WeakMap<object, object>()
export function sentenceCase<T>(copy: T): T {
  if (typeof copy === "string")
    return (/^[A-Z][A-Z ()/-]{3,}$/.test(copy) ? copy[0] + copy.slice(1).toLowerCase() : copy) as T
  if (typeof copy !== "object" || copy === null) return copy
  const known = cased.get(copy)
  if (known) return known as T
  const out = Object.fromEntries(Object.entries(copy).map(([key, value]) => [key, sentenceCase(value)])) as T
  cased.set(copy, out as object)
  return out
}

export function useCopy() {
  const zh = useLocale() === "zh"
  return {
    kanban: sentenceCase(zh ? kanbanZh : kanbanEn),
    auto: sentenceCase(zh ? autoZh : autoEn),
    items: sentenceCase(zh ? itemsZh : itemsEn),
    nav: (zh ? tasksZh : tasksEn).nav,
    group: (zh ? tasksZh : tasksEn).group,
    common: sentenceCase(zh ? commonZh : commonEn),
  }
}

export function fill(text: string, params: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (m, k: string) => String(params[k] ?? m))
}

export function useCronTranslate() {
  const { auto } = useCopy()
  return (key: string, params?: Record<string, string | number>): string => {
    let node: unknown = auto
    for (const part of key.replace(/^automations\./, "").split(".")) {
      node = node && typeof node === "object" ? Reflect.get(node, part) : undefined
    }
    return typeof node === "string" ? (params ? fill(node, params) : node) : key
  }
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

export function repoKey(repo: string): string {
  return repo.replace(/^\/private\//, "/").replace(/\/+$/, "")
}

export function projectLabel(repo: string, all: readonly string[]): string {
  const parts = pathParts(repo)
  const base = parts[parts.length - 1] ?? repo
  const clash = all.some((other) => other !== repo && pathParts(other).pop() === base)
  return clash && parts.length > 1 ? `${parts[parts.length - 2]}/${base}` : base
}

export function mergeRepos(...lists: readonly (readonly string[])[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const repo of lists.flat()) {
    if (!repo || repo.startsWith("ssh://")) continue
    const key = repoKey(repo)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(repo)
  }
  return out
}

export function useTaskRepos(model: AppModel): string[] {
  const payload = useStore(model.tasks)
  return mergeRepos(
    (payload?.tasks ?? []).filter((task) => !isNoProject(task) && !isBot(task)).map((task) => task.repo),
  )
}

export function useSelectedRepo(model: AppModel): string | undefined {
  const payload = useStore(model.tasks)
  const { taskId } = useStore(model.selection)
  return payload?.tasks.find((task) => task.id === taskId)?.repo
}

export function useReload(ms: number): readonly [number, () => void] {
  const [tick, setTick] = useState(0)
  useEffect(() => everyVisible(ms, () => setTick((n) => n + 1)), [ms])
  return [tick, useCallback(() => setTick((n) => n + 1), [])]
}

function typingInField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)
}

export function usePageKeys(onKey: (e: KeyboardEvent) => boolean): void {
  const latest = useRef(onKey)
  latest.current = onKey
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (e.defaultPrevented || dialog.get() || menu.get()) return
      const target = e.target instanceof HTMLElement ? e.target : null
      if (typingInField(target) || target?.closest(`.rail, .side-panel, ${TERMINAL}`)) return
      if (e.metaKey || e.altKey) return
      if (e.ctrlKey && e.key.toLowerCase() === "c" && window.getSelection()?.toString()) return
      if (latest.current(e)) {
        e.preventDefault()
        e.stopPropagation()
      }
    }
    window.addEventListener("keydown", handle)
    return () => window.removeEventListener("keydown", handle)
  }, [])
}

export function usePageFocus() {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => ref.current?.focus({ preventScroll: true }), [])
  return ref
}

export function closePageOnKey(e: {
  readonly metaKey: boolean
  readonly ctrlKey: boolean
  readonly altKey: boolean
  readonly key: string
  preventDefault(): void
}): void {
  if (e.metaKey || e.ctrlKey || e.altKey || (e.key !== "q" && e.key !== "Escape")) return
  e.preventDefault()
  page.set(null)
}
