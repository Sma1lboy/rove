"use client"
import { CommandPill } from "@/components/site/command"
import { useLang } from "@/lib/use-lang"
import { buttonClass } from "@sma1lboy/rove-ui/button.tsx"
import { CelestialPlate } from "@sma1lboy/rove-ui/celestial.tsx"
import Link from "next/link"

export function Closing() {
  const { t: { site: c }, to } = useLang()
  return (
    <section
      aria-labelledby="start"
      className="reveal grid items-center gap-x-10 gap-y-4 overflow-hidden rounded-panel bg-panel p-4 pt-6 sm:p-10 lg:grid-cols-[minmax(0,1fr)_22rem]"
    >
      <div className="flex min-w-0 flex-col items-start gap-5">
        <h2 id="start" className="max-w-lg text-balance font-semibold text-3xl tracking-tight sm:text-5xl">
          {c.closingTitle}
        </h2>
        <p className="max-w-md text-pretty text-muted-foreground leading-relaxed">{c.closingLead}</p>
        <CommandPill run="add @rove/button" raised />
        <div className="flex flex-wrap gap-2.5">
          <Link href={to("/installation")} className={buttonClass({ tone: "primary", size: "xl" })}>
            {c.getStarted}
          </Link>
          <Link href={to("/showcase")} className={buttonClass({ size: "xl" })}>
            {c.seePages}
          </Link>
        </div>
      </div>
      <CelestialPlate scene="rings" className="w-64! justify-self-center lg:w-full!" />
    </section>
  )
}
