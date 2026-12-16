import { useEffect, useRef, useState } from "react"
import { t } from "../i18n/index.ts"
import { whenPainted } from "../terminal/term-painted.ts"
import { ROW_TITLE_RUNNING } from "../ui/row.ts"
import { PLACEHOLDER } from "../ui/shell.ts"
import { BusyDots } from "../ui/status-dots.tsx"
import { placeholderWait } from "./opening-session.ts"

const OPENING_MAX_MS = 10_000
const HANDOFF_MS = 1000

let placeholderGoneAt = 0

export function useSlowSetup(id: string | null): string | null {
  const [shown, show] = useState<string | null>(null)
  useEffect(() => {
    if (!id) return
    const timer = setTimeout(() => show(id), 350)
    return () => {
      clearTimeout(timer)
      show(null)
    }
  }, [id])
  return shown === id ? id : null
}

export function useOpening(id: string | null, hasTab: boolean): { readonly pending: boolean; readonly shown: boolean } {
  const [over, end] = useState<string | null>(null)
  const [slow, show] = useState<string | null>(null)
  const since = useRef<{ readonly id: string; readonly at: number } | null>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: the first tab arriving restarts the wait
  useEffect(() => {
    if (!id) return
    const timer = setTimeout(() => end(id), OPENING_MAX_MS)
    const off = whenPainted(id, () => end(id))
    return () => {
      clearTimeout(timer)
      off()
    }
  }, [id, hasTab])
  useEffect(() => {
    if (!id) return
    if (since.current?.id !== id) since.current = { id, at: Date.now() }
    const timer = setTimeout(() => show(id), placeholderWait(hasTab, Date.now() - since.current.at))
    return () => clearTimeout(timer)
  }, [id, hasTab])
  const pending = id !== null && over !== id
  return { pending, shown: pending && (slow === id || Date.now() - placeholderGoneAt < HANDOFF_MS) }
}

export function PreparingWorktree({ title, opening }: { title?: string; opening?: boolean }) {
  useEffect(() => {
    placeholderGoneAt = Number.POSITIVE_INFINITY
    return () => {
      placeholderGoneAt = Date.now()
    }
  }, [])
  return (
    <output className={`${PLACEHOLDER} flex min-w-0 max-w-full flex-col items-start gap-3 px-4`}>
      {title && <span className="max-w-full truncate text-ink">{title}</span>}
      <span className="flex items-center gap-2">
        <span className={ROW_TITLE_RUNNING}>{t(opening ? "workspace.opening" : "newSession.preparing")}</span>
        <BusyDots />
      </span>
    </output>
  )
}
