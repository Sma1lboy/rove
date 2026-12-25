"use client"
import { DEMOS } from "@/components/demos.generated"
import { LOOKS, lookStyle, useLook } from "@/lib/look"
import { useLang } from "@/lib/use-lang"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { IconMoon, IconSun } from "@tabler/icons-react"
import { type CSSProperties, type ReactNode, useState } from "react"

const DARK_STAGE = "bg-canvas outline-hairline outline-border/60"
const tone = (dark?: boolean) =>
  dark === undefined
    ? "bg-panel dark:bg-canvas dark:outline-hairline dark:outline-border/60"
    : dark
      ? DARK_STAGE
      : "bg-panel"

export function Stage({
  style,
  dark,
  tall,
  children,
}: { style?: CSSProperties; dark?: boolean; tall?: boolean; children: ReactNode }) {
  return (
    <div
      style={style}
      className={`flex flex-wrap items-center justify-center gap-4 rounded-panel px-4 py-10 text-body text-foreground transition-colors duration-180 motion-reduce:transition-none sm:px-10 ${tall ? "min-h-56" : "min-h-36"} ${tone(dark)}`}
    >
      {children}
    </div>
  )
}

function LookPicker() {
  const { look, pick } = useLook()
  const { t } = useLang()
  return (
    <Segmented
      label={t.colours}
      value={look}
      picks={LOOKS.map((one) => (one.value === "shadcn" ? { ...one, label: t.shadcnDefault } : one))}
      onPick={pick}
    />
  )
}

function useStage() {
  const { look, dark: pageDark } = useLook()
  const [flipped, setFlipped] = useState(false)
  const [phone, setPhone] = useState(false)
  const [run, setRun] = useState(0)
  const dark = pageDark !== flipped
  const style = flipped || look === "shadcn" ? lookStyle(look, dark) : undefined
  return {
    look,
    dark,
    forced: flipped ? dark : undefined,
    style,
    flipped,
    phone,
    run,
    flip: () => setFlipped((on) => !on),
    turn: () => setPhone((on) => !on),
    reset: () => setRun((n) => n + 1),
  }
}

function Tools({ name, stage }: { name: string; stage: ReturnType<typeof useStage> }) {
  const { t } = useLang()
  return (
    <div className="flex items-center gap-0.5 rounded-control bg-panel p-0.5">
      <Button variant="icon" aria-label={t.previewReset} title={t.previewReset} onClick={stage.reset}>
        <Icon name="refresh" />
      </Button>
      <Button
        variant={stage.flipped ? "iconOn" : "icon"}
        aria-pressed={stage.flipped}
        aria-label={stage.dark ? t.previewLight : t.previewDark}
        title={stage.dark ? t.previewLight : t.previewDark}
        onClick={stage.flip}
      >
        {stage.dark ? <IconSun aria-hidden="true" /> : <IconMoon aria-hidden="true" />}
      </Button>
      <Button
        variant={stage.phone ? "iconOn" : "icon"}
        aria-pressed={stage.phone}
        aria-label={stage.phone ? t.previewWide : t.previewPhone}
        title={stage.phone ? t.previewWide : t.previewPhone}
        onClick={stage.turn}
        className="max-sm:hidden"
      >
        <Icon name="device-mobile" />
      </Button>
      <a
        href={frameUrl(name, stage)}
        target="_blank"
        rel="noreferrer"
        aria-label={t.previewOpen}
        title={t.previewOpen}
        className="grid size-7 flex-none place-items-center rounded-control text-subtle-foreground transition-colors duration-120 hover:bg-accent hover:text-foreground focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-ring motion-reduce:transition-none touch:size-10"
      >
        <Icon name="external" />
      </a>
    </div>
  )
}

const ROOM = { sm: "h-40", md: "h-88", lg: "h-104" } as const
export type Room = keyof typeof ROOM
export type Opens = "press" | "repeat" | "hover" | "context" | "type"

const frameUrl = (name: string, stage: { look: string; dark: boolean }, opens?: Opens) =>
  `/preview/${name}?look=${stage.look}&mode=${stage.dark ? "dark" : "light"}${opens ? `&open=${opens}` : ""}`

function Shown({
  name,
  tall,
  stage,
  opens,
  narrow,
  room = "lg",
}: {
  name: string
  tall?: boolean
  stage: ReturnType<typeof useStage>
  opens?: Opens
  narrow?: boolean
  room?: Room
}) {
  const Demo = DEMOS[name]
  const { t } = useLang()
  if (!Demo) return null
  if (stage.phone)
    return (
      <div className={`flex justify-center rounded-panel p-4 ${tone(stage.forced)}`}>
        <iframe
          key={`${frameUrl(name, stage)}#${stage.run}`}
          src={frameUrl(name, stage)}
          title={t.previewFrame}
          className="h-140 w-97.5 max-w-full rounded-[calc(var(--radius-panel)_-_1rem)] outline-hairline outline-border/60"
        />
      </div>
    )
  if (opens)
    return (
      <div
        style={stage.style}
        className={`overflow-hidden rounded-panel text-body text-foreground ${tone(stage.forced)}`}
      >
        <iframe
          key={`${frameUrl(name, stage, opens)}#${stage.run}`}
          src={frameUrl(name, stage, opens)}
          title={t.previewOpened}
          inert
          tabIndex={-1}
          aria-hidden="true"
          loading="lazy"
          className={
            narrow
              ? "mx-auto my-4 block h-128 w-97.5 max-w-[calc(100%-2rem)] rounded-[calc(var(--radius-panel)_-_1rem)] outline-hairline outline-border"
              : `block w-full ${ROOM[room]}`
          }
        />
        <div className="flex flex-wrap items-center justify-center gap-3 border-border/60 border-t-hairline px-4 py-4">
          <span className="text-meta text-subtle-foreground">{t.tryIt}</span>
          <Demo key={stage.run} />
        </div>
      </div>
    )
  return (
    <Stage style={stage.style} dark={stage.forced} tall={tall}>
      <Demo key={stage.run} />
    </Stage>
  )
}

export function Example({
  name,
  opens,
  narrow,
  room,
  children,
}: { name: string; opens?: Opens; narrow?: boolean; room?: Room; children: ReactNode }) {
  const { t } = useLang()
  const stage = useStage()
  const [view, setView] = useState<"preview" | "code">("preview")
  if (!DEMOS[name]) return null
  const main = !name.includes("/")
  return (
    <div className="mt-4 mb-10 flex flex-col gap-3">
      <div className="not-prose flex flex-wrap items-center justify-between gap-2">
        <Segmented
          label={t.show}
          value={view}
          picks={[
            { value: "preview", label: t.preview },
            { value: "code", label: t.code },
          ]}
          onPick={setView}
        />
        <div className="flex flex-wrap items-center gap-2">
          {main && <LookPicker />}
          <Tools name={name} stage={stage} />
        </div>
      </div>
      {view === "preview" ? (
        <div className="not-prose">
          <Shown name={name} tall={main} stage={stage} opens={opens} narrow={narrow} room={room} />
        </div>
      ) : (
        <div className="[&_figure]:my-0">{children}</div>
      )}
    </div>
  )
}

export function Preview({ name }: { name: string }) {
  const stage = useStage()
  if (!DEMOS[name]) return null
  return (
    <div className="not-prose my-6 flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <LookPicker />
        <Tools name={name} stage={stage} />
      </div>
      <Shown name={name} stage={stage} />
    </div>
  )
}
