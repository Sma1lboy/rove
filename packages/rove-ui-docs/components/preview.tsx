"use client"
import { DEMOS } from "@/components/demos.generated"
import themes from "@/lib/registry-themes.json"
import { type Palette, SHADCN_NEUTRAL } from "@/lib/shadcn-neutral"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { useTheme } from "next-themes"
import { type CSSProperties, type ReactNode, useEffect, useState } from "react"

export const LOOKS = [
  { value: "rove", label: "Rove" },
  { value: "shadcn", label: "shadcn default" },
] as const
type Look = (typeof LOOKS)[number]["value"]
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
