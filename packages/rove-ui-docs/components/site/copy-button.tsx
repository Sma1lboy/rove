"use client"
import { Button, type ButtonSize, type ButtonTone } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { useLang } from "@/lib/use-lang"
import { useEffect, useState } from "react"

const page = (url: string) =>
  fetch(url).then((res) => (res.ok ? res.text() : Promise.reject(new Error(res.statusText))))

export function CopyButton({
  text,
  url,
  label,
  bare = false,
  tone = "raised",
  size = "lg",
  className = "",
}: {
  text?: string | (() => string)
  url?: string
  label: string
  bare?: boolean
  tone?: ButtonTone
  size?: ButtonSize
  className?: string
}) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle")
  const { t } = useLang()
  useEffect(() => {
    if (state === "idle") return
    const timer = setTimeout(() => setState("idle"), 1600)
    return () => clearTimeout(timer)
  }, [state])
  const copy = async () => {
    try {
      if (url) await navigator.clipboard.write([new ClipboardItem({ "text/plain": page(url) })])
      else await navigator.clipboard.writeText((typeof text === "function" ? text() : text) ?? "")
      setState("done")
    } catch {
      setState("failed")
    }
  }
  const said = state === "done" ? t.copied : state === "failed" ? t.copyFailed : label
  return (
    <Button
      tone={tone}
      size={size}
      onClick={copy}
      aria-label={bare ? said : undefined}
      className={`flex-none gap-1.5 ${className}`}
    >
      <Icon name={state === "done" ? "check" : state === "failed" ? "alert-triangle" : "copy"} />
      {bare ? null : (
        <span className="grid *:[grid-area:1/1]">
          <span className="invisible">{label}</span>
          <span aria-live="polite">{said}</span>
        </span>
      )}
    </Button>
  )
}
