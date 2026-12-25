"use client"
import { EXAMPLES, type ExampleId, blockOf } from "@/components/showcase/ids"
import { CommandPill } from "@/components/site/command"
import { ModeSwitch } from "@/components/home/hero"
import { useLang } from "@/lib/use-lang"
import { buttonClass } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { reducedMotion } from "@sma1lboy/rove-ui/motion.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { Tabs } from "@sma1lboy/rove-ui/tabs.tsx"
import { useEffect, useRef, useState } from "react"

const isExample = (id: string): id is ExampleId => EXAMPLES.some((example) => example.id === id)

export function Viewer() {
  const [id, setId] = useState<ExampleId>("chat")
  const [width, setWidth] = useState<"desktop" | "tablet" | "phone">("desktop")
  const [loaded, setLoaded] = useState("")
  const strip = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const { t: { site: c }, to } = useLang()
  const [label = "", note = ""] = c.examples[id] ?? []
  const src = to(`/showcase/${id}`)
  const block = blockOf(id)
  useEffect(() => {
    const fromHash = () => {
      const want = location.hash.slice(1)
      if (isExample(want)) setId(want)
    }
    fromHash()
    addEventListener("hashchange", fromHash)
    return () => removeEventListener("hashchange", fromHash)
  }, [])
  // biome-ignore lint/correctness/useExhaustiveDependencies: the open example moves into view when it changes
  useEffect(() => {
    const el = strip.current
    const tab = el?.querySelector<HTMLElement>("[data-selected]")
    if (el && tab) el.scrollTo({ left: tab.offsetLeft - (el.clientWidth - tab.offsetWidth) / 2, behavior: reducedMotion() ? "auto" : "smooth" })
  }, [id])
  useEffect(() => {
    const doc = frame.current?.contentDocument
    const loadedBeforeHydration = doc?.readyState === "complete" && doc.URL !== "about:blank"
    if (loadedBeforeHydration) setLoaded(src)
  }, [src])
  const pick = (next: ExampleId) => {
    setId(next)
    history.replaceState(null, "", `#${next}`)
  }
  return (
    <div className="flex flex-col gap-3 text-body">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="max-w-full min-w-0 overflow-x-auto rounded-[calc(var(--radius-control)_+_4px)] scrollbar-none" ref={strip}>
          <Tabs
            label={c.example}
            boxed
            className="w-max! max-w-none! flex-nowrap!"
            tabs={EXAMPLES.map((one) => ({ id: one.id, label: c.examples[one.id]?.[0] ?? one.id }))}
            value={id}
            onChange={pick}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="max-sm:hidden">
            <Segmented
              label={c.width}
              value={width}
              picks={[
                { value: "desktop", label: c.desktop },
                { value: "tablet", label: c.tablet },
                { value: "phone", label: c.phoneWidth },
              ]}
              onPick={setWidth}
            />
          </div>
          <ModeSwitch />
          <a href={src} target="_blank" rel="noreferrer" className={`${buttonClass({ tone: "raised", size: "lg" })} gap-1`}>
            {c.openAlone} <Icon name="external" />
          </a>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 pl-1">
        <p className="text-muted-foreground">{note}</p>
        {block && <CommandPill run={`add @rove/${block}`} />}
      </div>
      <div className="flex justify-center rounded-[calc(var(--radius-panel)+8px)] bg-control p-2 max-sm:-mx-2">
        <div
          className={`relative w-full overflow-hidden rounded-panel bg-canvas transition-[max-width,height] duration-300 ease-snap motion-reduce:transition-none ${
            width === "phone" ? "h-190 max-w-97.5" : width === "tablet" ? "h-180 max-w-3xl" : "h-180 max-w-full"
          }`}
        >
          {loaded !== src && (
            <div aria-hidden="true" className="absolute inset-0 grid place-items-center text-muted-foreground">
              <span className="size-2 rounded-full bg-primary motion-safe:animate-mark-pulse" />
            </div>
          )}
          <iframe
            key={src}
            ref={frame}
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
