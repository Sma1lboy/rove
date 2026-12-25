"use client"
import { ModeSwitch } from "@/components/home/hero"
import { PresetCards } from "@/components/themes/preset-cards"
import { setHomeTheme, useHomeTheme } from "@/lib/home-theme"
import { usePageTheme, withTransition } from "@/lib/page-theme"
import { paletteOf } from "@/lib/presets"
import { useLang } from "@/lib/use-lang"
import { buttonClass } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import Link from "next/link"

const SHOWN = [
  "background",
  "foreground",
  "card",
  "primary",
  "border",
  "muted-foreground",
  "radius-control",
  "radius-icon",
  "radius-item",
  "radius-overlay",
  "radius-panel",
]

export function ThemeStrip() {
  const { t: { site: c }, to } = useLang()
  const theme = useHomeTheme()
  const dark = usePageTheme(theme)
  const palette = paletteOf(theme, dark ? "dark" : "light")
  return (
    <section aria-labelledby="themes" className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="flex flex-col gap-2">
          <h2 id="themes" className="font-semibold text-3xl tracking-tight sm:text-4xl">
            {c.themesTitle}
          </h2>
          <p className="max-w-xl text-pretty text-muted-foreground leading-relaxed">{c.themesLead}</p>
        </div>
        <ModeSwitch />
      </div>
      <PresetCards theme={theme} dark={dark} onPick={(next) => withTransition(() => setHomeTheme(next))} />
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto]">
        <pre className="overflow-x-auto rounded-panel bg-panel px-5 py-4 font-mono text-body leading-relaxed scrollbar-none sm:columns-2 sm:gap-x-10">
          {SHOWN.filter((name) => palette[name]).map((name) => (
            <span key={name} className="block whitespace-nowrap">
              <span className="text-muted-foreground">--{name}:</span> {palette[name]};
            </span>
          ))}
        </pre>
        <div className="flex flex-col items-start justify-between gap-4 rounded-panel bg-panel p-5 lg:w-80">
          <p className="text-pretty text-muted-foreground leading-relaxed">{c.themesNote(c.corners[theme.radius] ?? "")}</p>
          <Link href={to("/themes")} className={`${buttonClass({ tone: "ink", size: "xl" })} gap-2`}>
            {c.openPlayground} <Icon name="arrow-right" size="md" />
          </Link>
        </div>
      </div>
    </section>
  )
}
