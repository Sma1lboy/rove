import { Button, CAP_CENTRED } from "@sma1lboy/rove-ui/button.tsx"
import { Icon, type IconSize } from "@sma1lboy/rove-ui/icon.tsx"
import { Swap } from "@sma1lboy/rove-ui/motion.tsx"
import { type ComponentProps, type ReactNode, useEffect, useRef, useState } from "react"
import { t } from "../../i18n/index.ts"
import { toast } from "../../ui.ts"

export const COPIED_MS = 1500

export async function writeClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

export async function writeClipboardSoon(text: Promise<string | null>): Promise<boolean | null> {
  const blob = text.then((value) => {
    if (value === null) throw new Error("nothing to copy")
    return new Blob([value], { type: "text/plain" })
  })
  blob.catch(() => {})
  if (typeof ClipboardItem === "function" && navigator.clipboard?.write) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })])
      return true
    } catch {}
  }
  const value = await text.catch(() => null)
  return value === null ? null : writeClipboard(value)
}

type Props = {
  text: string | (() => string | Promise<string | null> | null)
  label: string
  icon?: IconSize
  children?: ReactNode
} & Omit<ComponentProps<typeof Button>, "onClick" | "children">

export function useCopied(): { done: boolean; copy: (text: Props["text"]) => Promise<void> } {
  const [done, setDone] = useState(false)
  const timer = useRef(0)
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
      window.clearTimeout(timer.current)
    }
  }, [])
  const copy = async (text: Props["text"]) => {
    const value = typeof text === "function" ? text() : text
    const ok =
      value instanceof Promise ? await writeClipboardSoon(value) : value == null ? null : await writeClipboard(value)
    if (ok === null) return
    if (!live.current) return
    window.clearTimeout(timer.current)
    setDone(ok)
    if (!ok) return void toast(t("menu.copyFailed"), "error")
    timer.current = window.setTimeout(() => setDone(false), COPIED_MS)
  }
  return { done, copy }
}

export function CopiedLabel({ done, children }: { done: boolean; children: ReactNode }) {
  const moved = useRef(false)
  if (done) moved.current = true
  const tick = <Icon name="check" />
  return (
    <span className="grid items-center *:col-start-1 *:row-start-1">
      <span className={`${CAP_CENTRED} ${done ? "opacity-0" : ""}`}>{children}</span>
      <span
        className={`${CAP_CENTRED} inline-flex items-center justify-center gap-1 ${done ? "" : "invisible"}`}
        aria-hidden="true"
      >
        {moved.current ? (
          <Swap on={done} className="inline-flex">
            {tick}
          </Swap>
        ) : (
          tick
        )}
        {t("menu.copyDone")}
      </span>
    </span>
  )
}

export function CopyButton({ text, label, icon, children, variant, ...rest }: Props) {
  const { done, copy } = useCopied()
  const glyph = <Icon name={done ? "check" : "copy"} size={icon} />
  return (
    <>
      <Button
        variant={children ? variant : (variant ?? "icon")}
        aria-label={label}
        title={label}
        data-copied={done ? "" : undefined}
        {...rest}
        onClick={() => void copy(text)}
      >
        {children ? <CopiedLabel done={done}>{children}</CopiedLabel> : glyph}
      </Button>
      <CopiedNote done={done} />
    </>
  )
}

export function CopiedNote({ done }: { done: boolean }) {
  return <output className="sr-only">{done ? t("menu.copyDone") : ""}</output>
}
