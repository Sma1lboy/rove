"use client"
import { DEMOS } from "@/components/demos.generated"
import themes from "@/lib/registry-themes.json"
import { type Palette, SHADCN_NEUTRAL } from "@/lib/shadcn-neutral"
import { buttonClass } from "@sma1lboy/rove-ui/button.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { Tabs } from "@sma1lboy/rove-ui/tabs.tsx"
import { useTheme } from "next-themes"
import { type CSSProperties, type ReactNode, useEffect, useState } from "react"

export const LOOKS = [
  { value: "rove", label: "Rove" },
  { value: "shadcn", label: "shadcn default" },
] as const
type Look = (typeof LOOKS)[number]["value"]
const VIEWS = [
  { id: "preview", label: "Preview" },
  { id: "code", label: "Code" },
] as const
const KEY = "rove-ui-preview-look"

export function themeStyle(palette: Palette, dark: boolean): CSSProperties {
  const all = { ...themes.base.light, ...(dark ? themes.base.dark : {}), ...palette }
  return Object.fromEntries(Object.entries(all).map(([name, value]) => [`--${name}`, value]))
}

export function Stage({ style, children }: { style?: CSSProperties; children: ReactNode }) {
  return (
    <div
      style={style}
      className="flex min-h-32 flex-wrap items-center justify-center gap-4 rounded-md border border-border bg-background p-6 text-body text-foreground"
    >
      {children}
    </div>
  )
}

export function useLook() {
  const dark = useTheme().resolvedTheme === "dark"
  const [look, setLook] = useState<Look>("rove")
  useEffect(() => setLook(localStorage.getItem(KEY) === "shadcn" ? "shadcn" : "rove"), [])
  const pick = (next: Look) => {
    localStorage.setItem(KEY, next)
    setLook(next)
  }
  const style = look === "shadcn" ? themeStyle(SHADCN_NEUTRAL[dark ? "dark" : "light"], dark) : undefined
  return { look, pick, style, dark }
}

export function Example({ name, children }: { name: string; children: ReactNode }) {
  const Demo = DEMOS[name]
  const { look, pick, style } = useLook()
  const [tab, setTab] = useState<"preview" | "code">("preview")
  if (!Demo) return null
  return (
    <div className="my-4 flex flex-col gap-2">
      <div className="not-prose flex flex-wrap items-center justify-between gap-2">
        <Tabs tabs={VIEWS} value={tab} onChange={setTab} />
        {tab === "preview" && <Segmented label="Colours" value={look} picks={LOOKS} onPick={pick} />}
      </div>
      {tab === "preview" ? (
        <div className="not-prose">
          <Stage style={style}>
            <Demo />
          </Stage>
        </div>
      ) : (
        <div className="[&_figure]:my-0">{children}</div>
      )}
    </div>
  )
}

export function PageLinks({ source, registry }: { source: string; registry: string }) {
  return (
    <div className="not-prose -mt-4 mb-6 flex gap-2">
      <a href={source} className={buttonClass({ size: "sm" })}>
        Source
      </a>
      <a href={registry} className={buttonClass({ size: "sm" })}>
        Registry item
      </a>
    </div>
  )
}

export function Preview({ name }: { name: string }) {
  const Demo = DEMOS[name]
  const { look, pick, style } = useLook()
  if (!Demo) return null
  return (
    <div className="not-prose flex flex-col items-end gap-2">
      <Segmented label="Colours" value={look} picks={LOOKS} onPick={pick} />
      <div className="w-full">
        <Stage style={style}>
          <Demo />
        </Stage>
      </div>
    </div>
  )
}
