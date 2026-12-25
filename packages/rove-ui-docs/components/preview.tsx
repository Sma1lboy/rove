"use client"
import { DEMOS } from "@/components/demos.generated"
import { LOOKS, useLook } from "@/lib/look"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { type CSSProperties, type ReactNode, useState } from "react"

const VIEWS = [
  { value: "preview", label: "Preview" },
  { value: "code", label: "Code" },
] as const

export function Stage({ style, tall, children }: { style?: CSSProperties; tall?: boolean; children: ReactNode }) {
  return (
    <div
      style={style}
      className={`flex flex-wrap items-center justify-center gap-4 rounded-panel bg-panel px-4 py-10 text-body text-foreground sm:px-10 ${tall ? "min-h-56" : "min-h-36"} ${style ? "outline-6 outline-canvas" : ""}`}
    >
      {children}
    </div>
  )
}

function LookPicker() {
  const { look, pick } = useLook()
  return <Segmented label="Colours" value={look} picks={LOOKS} onPick={pick} />
}

export function Example({ name, children }: { name: string; children: ReactNode }) {
  const Demo = DEMOS[name]
  const { style } = useLook()
  const [view, setView] = useState<"preview" | "code">("preview")
  if (!Demo) return null
  const main = !name.includes("/")
  return (
    <div className="mt-4 mb-10 flex flex-col gap-3">
      <div className="not-prose flex flex-wrap items-center justify-between gap-2">
        <Segmented label="Show" value={view} picks={VIEWS} onPick={setView} />
        {main && <LookPicker />}
      </div>
      {view === "preview" ? (
        <div className="not-prose">
          <Stage style={style} tall={main}>
            <Demo />
          </Stage>
        </div>
      ) : (
        <div className="[&_figure]:my-0">{children}</div>
      )}
    </div>
  )
}

export function Preview({ name }: { name: string }) {
  const Demo = DEMOS[name]
  const { style } = useLook()
  if (!Demo) return null
  return (
    <div className="not-prose my-6 flex flex-col gap-3">
      <div className="self-end">
        <LookPicker />
      </div>
      <Stage style={style}>
        <Demo />
      </Stage>
    </div>
  )
}
