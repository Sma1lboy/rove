"use client"
import { DEMOS } from "@/components/demos.generated"
import { Stage } from "@/components/preview"
import { CopyButton } from "@/components/site/copy-button"
import { themeStyle, useDark } from "@/lib/look"
import themes from "@/lib/registry-themes.json"
import { type Palette, SHADCN_NEUTRAL } from "@/lib/shadcn-neutral"
import { useLang } from "@/lib/use-lang"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { useState } from "react"

const STARTS = [
  { value: "rove", label: "Rove" },
  { value: "shadcn", label: "shadcn default" },
] as const
type Start = (typeof STARTS)[number]["value"]

const PRESETS: Record<Start, { light: Palette; dark: Palette }> = { rove: themes.rove, shadcn: SHADCN_NEUTRAL }
const SHOWN = ["button", "segmented", "text-field", "switch", "chip", "agent-status", "error-line", "settings-rows"]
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
  const mode = useDark() ? "dark" : "light"
  const [start, setStart] = useState<Start>("rove")
  const { t } = useLang()
  const [edits, setEdits] = useState<Record<string, Palette>>({})
  const slot = `${start}-${mode}`
  const palette = { ...PRESETS[start][mode], ...edits[slot] }
  const css = `${mode === "dark" ? ".dark" : ":root"} {\n${Object.entries(palette)
    .map(([name, value]) => `  --${name}: ${value};`)
    .join("\n")}\n}`
  return (
    <div className="not-prose my-6 flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          label={t.startFrom}
          value={start}
          picks={STARTS.map((one) => (one.value === "shadcn" ? { ...one, label: t.shadcnDefault } : one))}
          onPick={setStart}
        />
        <Button tone="raised" size="lg" onClick={() => setEdits({ ...edits, [slot]: {} })}>
          {t.reset}
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-panel bg-panel p-4 sm:grid-cols-3">
        {Object.entries(palette)
          .filter(([, value]) => OPAQUE.test(value))
          .map(([name, value]) => (
            <label
              key={name}
              className="flex min-w-0 cursor-pointer items-center gap-2.5 rounded-item px-2 py-1.5 text-body transition-colors duration-120 hover:bg-accent motion-reduce:transition-none"
            >
              <input
                type="color"
                value={hex(value)}
                onChange={(e) => setEdits({ ...edits, [slot]: { ...edits[slot], [name]: e.target.value } })}
                className="size-7 flex-none cursor-pointer appearance-none overflow-hidden rounded-full border-hairline border-border bg-transparent p-0 [&::-moz-color-swatch]:border-none [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:border-none"
              />
              <span className="truncate">{name}</span>
            </label>
          ))}
      </div>
      <div
        style={themeStyle(palette, mode === "dark")}
        className="-mx-3 rounded-[calc(var(--radius-panel)+12px)] bg-canvas p-3"
      >
        <Stage>
          {SHOWN.map((name) => {
            const Demo = DEMOS[name]
            return Demo ? (
              <div key={name} className="flex w-full flex-wrap items-center justify-center gap-4">
                <Demo />
              </div>
            ) : null
          })}
        </Stage>
      </div>
      <div className="dark relative rounded-panel bg-panel text-foreground">
        <pre className="max-h-80 overflow-auto p-5 font-mono text-body leading-relaxed">{css}</pre>
        <CopyButton
          label={mode === "dark" ? t.copyDark : t.copyLight}
          tone="neutral"
          text={css}
          className="absolute! top-3 right-3"
        />
      </div>
    </div>
  )
}
