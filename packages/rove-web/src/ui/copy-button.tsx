import { IconCheck, IconCopy } from "@tabler/icons-react"
import { type ComponentProps, type ReactNode, useEffect, useRef, useState } from "react"
import { t } from "../i18n/index.ts"
import { toast } from "../ui.ts"
import { Button } from "./button.tsx"
import { Swap } from "./motion.tsx"

export const COPIED_MS = 1500

const CAP = "[text-box:trim-both_cap_alphabetic]"

export async function writeClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

type Props = {
  text: string | (() => string | Promise<string | null> | null)
  label: string
  icon?: string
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
    const value = typeof text === "function" ? await text() : text
    if (value == null) return
    const ok = await writeClipboard(value)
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
  const tick = <IconCheck className="size-3.5" aria-hidden="true" />
  return (
    <span className="grid *:col-start-1 *:row-start-1">
      <span className={`${CAP} ${done ? "opacity-0" : ""}`}>{children}</span>
      <span
        className={`${CAP} inline-flex items-center justify-center gap-1 ${done ? "" : "invisible"}`}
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

export function CopyButton({ text, label, icon = "", children, variant, ...rest }: Props) {
  const { done, copy } = useCopied()
  const moved = useRef(false)
  if (done) moved.current = true
  const glyph = done ? (
    <IconCheck className={icon} aria-hidden="true" />
  ) : (
    <IconCopy className={icon} aria-hidden="true" />
  )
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
        {children ? (
          <CopiedLabel done={done}>{children}</CopiedLabel>
        ) : moved.current ? (
          <Swap on={done} className="grid place-items-center">
            {glyph}
          </Swap>
        ) : (
          glyph
        )}
      </Button>
      <CopiedNote done={done} />
    </>
  )
}

export function CopiedNote({ done }: { done: boolean }) {
  return <output className="sr-only">{done ? t("menu.copyDone") : ""}</output>
}
