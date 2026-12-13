import type { ReactNode } from "react"
import { t } from "../i18n/index.ts"
import { Button } from "./button.tsx"
import { SETTINGS_STATUS } from "./settings.ts"
import { PENDING_BLOCK } from "./transcript.ts"

export const staleClass = (stale: boolean): string =>
  `motion-safe:animate-blur-in transition-[opacity,filter] duration-200 ease-out motion-reduce:transition-none ${stale ? "stale-on opacity-50 blur-[1.5px] in-[.stale-on]:opacity-100 in-[.stale-on]:blur-none" : ""}`

export function Stale({
  stale,
  className = "",
  children,
}: { stale: boolean; className?: string; children: ReactNode }) {
  return (
    <div className={`${staleClass(stale)} ${className}`} aria-busy={stale || undefined}>
      {children}
    </div>
  )
}

const PENDING_WIDTHS = ["w-3/5", "w-2/5", "w-1/2"]

export function Pending({
  rows = 3,
  row = "h-7",
  className = "",
}: { rows?: number; row?: string; className?: string }) {
  return (
    <output className={`flex flex-col ${className}`} aria-busy aria-label={t("preview.loading")} data-pending>
      {Array.from({ length: rows }, (_, n) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: identical placeholder bars, never reordered
        <span key={n} className={`flex items-center ${row}`}>
          <span className={`h-3 ${PENDING_WIDTHS[n % PENDING_WIDTHS.length]} ${PENDING_BLOCK}`} />
        </span>
      ))}
    </output>
  )
}

export function SectionPending(props: {
  failed: boolean
  error?: string
  rows?: number
  row?: string
  className?: string
  onRetry: () => void
}) {
  if (!props.failed) return <Pending rows={props.rows ?? 4} row={props.row} className={props.className} />
  return (
    <p className={SETTINGS_STATUS}>
      {t("settings.loadFailed", { error: props.error ?? "" })}{" "}
      <Button onClick={props.onRetry}>{t("settings.retry")}</Button>
    </p>
  )
}
