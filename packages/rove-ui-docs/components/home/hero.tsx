"use client"
import { CommandPill } from "@/components/site/command"
import { useDark, useSetMode } from "@/lib/look"
import { useLang } from "@/lib/use-lang"
import { buttonClass } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import Link from "next/link"

export function ModeSwitch() {
  const { t: { site: c } } = useLang()
  const dark = useDark()
  const setMode = useSetMode()
  return (
    <Segmented
      label={c.mode}
      value={dark ? "dark" : "light"}
      picks={[
        { value: "light", label: c.light },
        { value: "dark", label: c.dark },
      ]}
      onPick={setMode}
    />
  )
}

export function Hero({ count }: { count: number }) {
  const { t: { site: c }, to, lang } = useLang()
  return (
    <section className="grid grid-cols-[minmax(0,1fr)] gap-x-16 gap-y-6 pt-8 pb-10 sm:pt-14 sm:pb-12 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-end">
      <div className="flex min-w-0 flex-col items-start gap-5">
        <Link
          href={to("/components")}
          className="inline-flex min-h-7 items-center gap-2 rounded-control bg-panel py-1 pr-2.5 pl-3 font-medium text-body text-muted-foreground transition-colors duration-120 hover:text-foreground focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-ring motion-reduce:transition-none"
        >
          <span aria-hidden="true" className="size-1.5 rounded-full bg-primary" />
          {c.heroBadge(count)}
          <Icon name="arrow-right" />
        </Link>
        <h1
          className={`text-balance font-semibold text-[2.75rem] sm:text-7xl ${lang === "zh" ? "leading-[1.12] tracking-[-0.02em]" : "leading-none tracking-[-0.04em]"}`}
        >
          {c.heroTitle}
        </h1>
      </div>
      <div className="flex min-w-0 flex-col items-start gap-5 lg:pb-1.5">
        <p className="max-w-xl text-pretty text-lg text-muted-foreground leading-relaxed">{c.heroLead}</p>
        <div className="flex max-w-full flex-wrap items-center gap-2.5">
          <Link href={to("/installation")} className={buttonClass({ tone: "primary", size: "xl" })}>
            {c.getStarted}
          </Link>
          <Link href={to("/components")} className={buttonClass({ tone: "raised", size: "xl" })}>
            {c.browse}
          </Link>
        </div>
        <CommandPill run="add @rove/button" />
      </div>
    </section>
  )
}

export function StageCaption() {
  const { t: { site: c } } = useLang()
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 pb-4">
      <p className="flex items-center gap-2.5 text-muted-foreground">
        <span aria-hidden="true" className="size-1.5 flex-none rounded-full bg-success motion-safe:animate-mark-pulse" />
        {c.stageCaption}
      </p>
      <ModeSwitch />
    </div>
  )
}
