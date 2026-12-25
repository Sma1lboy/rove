"use client"
import { EXAMPLES, type ExampleId } from "@/components/showcase/ids"
import { ModeSwitch } from "@/components/home/hero"
import { useLang } from "@/lib/use-lang"
import { buttonClass } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { Tabs } from "@sma1lboy/rove-ui/tabs.tsx"
import { useEffect, useState } from "react"

const isExample = (id: string): id is ExampleId => EXAMPLES.some((example) => example.id === id)

export function Viewer() {
  const [id, setId] = useState<ExampleId>("chat")
  const [width, setWidth] = useState<"desktop" | "phone">("desktop")
  const [loaded, setLoaded] = useState("")
  const { t: { site: c }, to } = useLang()
  const [label = "", note = ""] = c.examples[id] ?? []
  const src = to(`/showcase/${id}`)
  useEffect(() => {
    const fromHash = () => {
      const want = location.hash.slice(1)
      if (isExample(want)) setId(want)
    }
    fromHash()
    addEventListener("hashchange", fromHash)
    return () => removeEventListener("hashchange", fromHash)
  }, [])
  const pick = (next: ExampleId) => {
    setId(next)
    history.replaceState(null, "", `#${next}`)
  }
  return (
    <div className="flex flex-col gap-3 text-body">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="max-w-full min-w-0 overflow-x-auto rounded-control">
          <Tabs
            label={c.example}
            boxed
            tabs={EXAMPLES.map((one) => ({ id: one.id, label: c.examples[one.id]?.[0] ?? one.id }))}
            value={id}
            onChange={pick}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label={c.width}
            value={width}
            picks={[
              { value: "desktop", label: c.desktop },
              { value: "phone", label: c.phoneWidth },
            ]}
            onPick={setWidth}
          />
          <ModeSwitch />
          <a href={src} target="_blank" rel="noreferrer" className={`${buttonClass({ tone: "raised", size: "lg" })} gap-1.5`}>
            {c.openAlone} <Icon name="external" />
          </a>
        </div>
      </div>
      <p className="pl-1 text-muted-foreground">{note}</p>
      <div className="flex justify-center rounded-[calc(var(--radius-panel)+8px)] bg-control p-2 max-sm:-mx-2">
        <div
          className={`relative w-full overflow-hidden bg-canvas transition-[max-width,height] duration-300 ease-snap motion-reduce:transition-none ${
            width === "phone" ? "h-190 max-w-97.5 rounded-panel" : "h-180 max-w-full rounded-panel"
          }`}
        >
          {loaded !== src && (
            <div aria-hidden="true" className="absolute inset-0 grid place-items-center text-muted-foreground">
              <span className="size-2 rounded-full bg-primary motion-safe:animate-mark-pulse" />
            </div>
          )}
          <iframe
            key={src}
            src={src}
            title={c.exampleFrame(label)}
            onLoad={() => setLoaded(src)}
            className={`size-full border-0 transition-opacity duration-200 motion-reduce:transition-none ${loaded === src ? "opacity-100" : "opacity-0"}`}
          />
        </div>
      </div>
    </div>
  )
}
