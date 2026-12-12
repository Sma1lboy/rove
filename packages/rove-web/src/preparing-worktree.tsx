import { useEffect, useState } from "react"
import { t } from "./i18n/index.ts"
import { ROW_TITLE_RUNNING } from "./ui/row.ts"
import { PLACEHOLDER } from "./ui/shell.ts"
import { BusyDots } from "./ui/status-dots.tsx"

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

export function PreparingWorktree({ title }: { title?: string }) {
  return (
    <output className={`${PLACEHOLDER} flex min-w-0 max-w-full flex-col items-start gap-3 px-4`}>
      {title && <span className="max-w-full truncate text-ink">{title}</span>}
      <span className="flex items-center gap-2">
        <span className={ROW_TITLE_RUNNING}>{t("newSession.preparing")}</span>
        <BusyDots />
      </span>
    </output>
  )
}
