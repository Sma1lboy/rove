import { useEffect, useRef, useState } from "react"
import { cn } from "../cn"
import { Icon } from "../icon"
import { iconButton } from "../recipes"

export const AI_FOCUS = "focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-ring"
export const AI_TINT = {
  primary: "text-[color-mix(in_oklab,var(--primary)_85%,var(--foreground))]",
  success: "text-[color-mix(in_oklab,var(--success)_85%,var(--foreground))]",
  warning: "text-[color-mix(in_oklab,var(--warning)_85%,var(--foreground))]",
  info: "text-[color-mix(in_oklab,var(--info)_85%,var(--foreground))]",
  danger: "text-[color-mix(in_oklab,var(--destructive)_85%,var(--foreground))]",
} as const
export const AI_BLOCK = "rounded-(--block-radius,var(--radius-overlay)) bg-control"
export const AI_NESTED = "[--block-radius:var(--radius-item)]"

const COPIED_MS = 1600

export function useCopied(): [boolean, (text: string) => void] {
  const [copied, setCopied] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const copy = (text: string) => {
    void navigator.clipboard?.writeText(text).catch(() => {})
    setCopied(true)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setCopied(false), COPIED_MS)
  }
  return [copied, copy]
}

export function CopyButton({
  text,
  label = "Copy",
  copiedLabel = "Copied",
  className,
  onCopy,
}: {
  text: string | (() => string)
  label?: string
  copiedLabel?: string
  className?: string
  onCopy?: () => void
}) {
  const [copied, copy] = useCopied()
  const says = copied ? copiedLabel : label
  return (
    <button
      type="button"
      title={says}
      aria-label={says}
      className={cn(iconButton({ small: true }), AI_FOCUS, copied && AI_TINT.success, className)}
      onClick={() => {
        copy(typeof text === "function" ? text() : text)
        onCopy?.()
      }}
    >
      <Icon
        key={String(copied)}
        name={copied ? "check" : "copy"}
        className={copied ? "motion-safe:animate-pop" : undefined}
      />
      <span className="sr-only" aria-live="polite">
        {copied ? copiedLabel : ""}
      </span>
    </button>
  )
}
