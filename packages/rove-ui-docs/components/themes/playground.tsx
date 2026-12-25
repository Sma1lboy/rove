"use client"
import { Card } from "@/components/home/card"
import { Feedback, Fields, Overlays } from "@/components/home/categories"
import { useOnScreen } from "@/components/home/live-chat"
import {
  ControlsCard,
  MenuCard,
  PairCard,
  SettingsCard,
  StatesCard,
  WorktreeCard,
} from "@/components/home/piece-cards"
import { SESSIONS } from "@/components/home/sessions"
import { ChatCard } from "@/components/home/stage"
import { Command } from "@/components/site/command"
import { CopyButton } from "@/components/site/copy-button"
import { PresetCards } from "@/components/themes/preset-cards"
import { ModeSwitch } from "@/components/home/hero"
import { useLang } from "@/lib/use-lang"
import { usePageTheme, withTransition } from "@/lib/page-theme"
import {
  ACCENTS,
  type AccentId,
  BASES,
  type BaseId,
  RADII,
  ROVE,
  type RadiusId,
  type Theme,
  accentOf,
  cssOf,
  presetOf,
} from "@/lib/presets"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { type ReactNode, useState } from "react"

const SWATCH =
  "inline-flex min-h-8 cursor-pointer items-center gap-2 rounded-control bg-control py-1 pr-3 pl-2 font-medium text-meta text-muted-foreground transition-[color,background-color,scale] duration-120 ease-out hover:bg-selected hover:text-foreground focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-ring active:scale-97 aria-pressed:bg-foreground aria-pressed:text-background motion-reduce:transition-none motion-reduce:active:scale-none touch:min-h-10"
const DOT = "size-4 flex-none rounded-full outline-hairline outline-border-strong/40"

function Knob({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="pl-1 font-medium text-meta text-subtle-foreground">{label}</h3>
      {children}
    </div>
  )
}

export function Playground() {
  return (
    <>
      <PlaygroundHead />
      <PlaygroundBody />
    </>
  )
}

function PlaygroundHead() {
  const { t: { site: c } } = useLang()
  return (
    <header className="flex flex-col gap-3 pt-8 pb-8 sm:pt-12">
      <h1 className="font-semibold text-4xl tracking-[-0.03em] sm:text-6xl">{c.playgroundTitle}</h1>
      <p className="max-w-2xl text-pretty text-lg text-muted-foreground leading-relaxed">{c.playgroundLead}</p>
    </header>
  )
}

function PlaygroundBody() {
  const [theme, setTheme] = useState<Theme>(ROVE)
  const dark = usePageTheme(theme)
  const { t: { site: c }, lang } = useLang()
  const [board, seen] = useOnScreen<HTMLDivElement>()
  const mode = dark ? "dark" : "light"
  const change = (next: Partial<Theme>) => withTransition(() => setTheme({ ...theme, ...next }))
  const custom = theme.accent.startsWith("#")
  const preset = presetOf(theme)
  const session = SESSIONS[lang][0]
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3 lg:grid-cols-[20rem_minmax(0,1fr)]">
      <aside aria-label={c.themeControls} className="flex flex-col gap-3 text-body lg:sticky lg:top-20">
        <PresetCards theme={theme} dark={dark} onPick={change} className="grid-cols-2 sm:grid-cols-3 lg:grid-cols-2" />
        <div className="flex flex-col gap-5 rounded-panel bg-panel p-4">
          <Knob label={c.mode}>
            <ModeSwitch />
          </Knob>
          <Knob label={c.cornersLabel}>
            <Segmented
              label={c.cornersLabel}
              value={theme.radius}
              picks={(Object.keys(RADII) as RadiusId[]).map((value) => ({ value, label: c.corners[value] ?? value }))}
              onPick={(radius) => change({ radius })}
            />
          </Knob>
          <Knob label={c.pageColour}>
            <div role="group" aria-label={c.pageColour} className="flex flex-wrap gap-1.5">
              {(Object.keys(BASES) as BaseId[]).map((id) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={theme.base === id}
                  className={SWATCH}
                  onClick={() => change({ base: id })}
                >
                  <span aria-hidden="true" className={DOT} style={{ background: BASES[id][mode].secondary }} />
                  {c.bases[id]}
                </button>
              ))}
            </div>
          </Knob>
          <Knob label={c.accent}>
            <div role="group" aria-label={c.accent} className="flex flex-wrap gap-1.5">
              {(Object.keys(ACCENTS) as AccentId[]).map((id) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={theme.accent === id}
                  className={SWATCH}
                  onClick={() => change({ accent: id })}
                >
                  <span aria-hidden="true" className={DOT} style={{ background: ACCENTS[id][mode] }} />
                  {c.accents[id]}
                </button>
              ))}
              <label className={`${SWATCH} relative ${custom ? "bg-foreground! text-background!" : ""}`}>
                <span aria-hidden="true" className={DOT} style={{ background: accentOf(theme.accent, mode) }} />
                {c.yourOwn}
                <input
                  type="color"
                  aria-label={c.ownAccent}
                  value={custom ? theme.accent : accentOf(theme.accent, "light")}
                  onChange={(e) => setTheme({ ...theme, accent: e.target.value as `#${string}` })}
                  className="absolute inset-0 size-full cursor-pointer opacity-0"
                />
              </label>
            </div>
          </Knob>
          <div className="flex items-center justify-between gap-3">
            <p className="pl-1 text-meta text-muted-foreground">{preset ? preset.label : c.ownTheme}</p>
            <Button disabled={preset?.id === "rove"} onClick={() => change(ROVE)}>
              {c.reset}
            </Button>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-col gap-3">
        <div ref={board} className="grid gap-3 text-body md:grid-cols-2 xl:grid-cols-12">
          {session && (
            <ChatCard session={session} playing={seen} className="md:col-span-2 xl:col-span-7 xl:row-span-2" />
          )}
          <ControlsCard className="xl:col-span-5" />
          <SettingsCard className="xl:col-span-5" />
          <MenuCard className="xl:col-span-3" />
          <StatesCard key={`${theme.base} ${theme.accent} ${dark}`} className="xl:col-span-4" named />
          <WorktreeCard className="xl:col-span-5" />
          <Card title={c.fields} className="xl:col-span-4">
            <div className="grid flex-1 place-items-center py-2">
              <Fields />
            </div>
          </Card>
          <Card title={c.overlaysToasts} className="xl:col-span-4">
            <div className="flex flex-1 flex-col items-center justify-center gap-4 py-2">
              <Overlays />
              <Feedback />
            </div>
          </Card>
          <PairCard className="md:col-span-2 xl:col-span-4" />
        </div>

        <section aria-labelledby="use" className="mt-9 flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <h2 id="use" className="font-semibold text-3xl tracking-tight">
              {c.useTheme}
            </h2>
            <p className="max-w-xl text-pretty text-muted-foreground leading-relaxed">
              {preset?.id === "rove" ? c.useRove : c.useOwn}
            </p>
          </div>
          <ol className="flex min-w-0 flex-col gap-5">
            <li className="flex min-w-0 flex-col gap-2">
              <p className="font-medium">{c.useStep1}</p>
              <Command run={preset?.id === "rove" ? "add @rove/theme-rove" : "add @rove/theme"} className="" />
            </li>
            <li className="flex min-w-0 flex-col gap-2">
              <p className="font-medium">{preset?.id === "rove" ? c.useStep2Rove : c.useStep2}</p>
              <div className="dark relative rounded-panel bg-panel text-foreground">
                <pre className="max-h-96 overflow-auto p-5 pb-16 [mask-image:linear-gradient(to_bottom,black_calc(100%-4rem),transparent)] font-mono text-body leading-relaxed">{cssOf(theme)}</pre>
                <CopyButton
                  label={c.copyCss}
                  tone="neutral"
                  text={() => cssOf(theme)}
                  className="absolute! top-3 right-3"
                />
              </div>
            </li>
          </ol>
        </section>
      </div>
    </div>
  )
}
