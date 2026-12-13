"use client"
import { DEMOS } from "@/components/demos.generated"
import { Stage, themeStyle } from "@/components/preview"
import themes from "@/lib/registry-themes.json"
import { type Palette, SHADCN_NEUTRAL } from "@/lib/shadcn-neutral"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { useTheme } from "next-themes"
import { useState } from "react"

const STARTS = [
  { value: "rove", label: "Rove" },
  { value: "shadcn", label: "shadcn default" },
] as const
type Start = (typeof STARTS)[number]["value"]

const PRESETS: Record<Start, { light: Palette; dark: Palette }> = { rove: themes.rove, shadcn: SHADCN_NEUTRAL }
const SHOWN = ["button", "chip", "segmented", "switch", "agent-status", "confirm-inline", "settings-rows"]
const OPAQUE = /^(#[0-9a-f]{6}|oklch\([^/]+\))$/i

function hex(value: string) {
  if (value.startsWith("#") || typeof document === "undefined") return value
  const ctx = document.createElement("canvas").getContext("2d")
  if (!ctx) return value
  ctx.fillStyle = value
  ctx.fillRect(0, 0, 1, 1)
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
  return `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("")}`
}

export function ThemeBuilder() {
  const mode = useTheme().resolvedTheme === "dark" ? "dark" : "light"
  const [start, setStart] = useState<Start>("rove")
  const [edits, setEdits] = useState<Record<string, Palette>>({})
  const [copied, setCopied] = useState(false)
  const slot = `${start}-${mode}`
  const palette = { ...PRESETS[start][mode], ...edits[slot] }
  const css = `${mode === "dark" ? ".dark" : ":root"} {\n${Object.entries(palette)
    .map(([name, value]) => `  --${name}: ${value};`)
    .join("\n")}\n}`
  const copy = async () => {
    await navigator.clipboard.writeText(css)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <div className="not-prose flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented label="Start from" value={start} picks={STARTS} onPick={setStart} />
        <Button onClick={() => setEdits({ ...edits, [slot]: {} })}>Reset</Button>
      </div>
      <div className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3">
        {Object.entries(palette)
          .filter(([, value]) => OPAQUE.test(value))
          .map(([name, value]) => (
            <label key={name} className="flex items-center gap-2 font-mono text-meta text-fd-muted-foreground">
              <input
                type="color"
                value={hex(value)}
                onChange={(e) => setEdits({ ...edits, [slot]: { ...edits[slot], [name]: e.target.value } })}
                className="size-6 flex-none cursor-pointer rounded-sm border border-fd-border bg-transparent p-0"
              />
              {name}
            </label>
          ))}
      </div>
      <Stage style={themeStyle(palette, mode === "dark")}>
        {SHOWN.map((name) => {
          const Demo = DEMOS[name]
          return Demo ? (
            <div key={name} className="flex w-full flex-wrap items-center justify-center gap-4">
              <Demo />
            </div>
          ) : null
        })}
      </Stage>
      <div className="flex flex-col items-end gap-2">
        <Button onClick={copy}>{copied ? "Copied" : `Copy the ${mode} colours`}</Button>
        <pre className="max-h-72 w-full overflow-auto rounded-md border border-fd-border bg-fd-card p-4 font-mono text-meta">
          {css}
        </pre>
      </div>
    </div>
  )
}
