"use client"
import { useLang } from "@/lib/use-lang"
import { buttonClass } from "@sma1lboy/rove-ui/button.tsx"
import Link from "next/link"

export function ShowcaseHead() {
  const { t: { site: c } } = useLang()
  return (
    <header className="flex flex-col gap-3 pt-8 pb-8 sm:pt-12">
      <h1 className="font-semibold text-4xl tracking-[-0.03em] sm:text-6xl">{c.showcaseTitle}</h1>
      <p className="max-w-2xl text-pretty text-lg text-muted-foreground leading-relaxed">{c.showcaseLead}</p>
    </header>
  )
}

export function BlocksNote() {
  const { t: { site: c }, to } = useLang()
  return (
    <section
      aria-labelledby="next"
      className="reveal mt-12 flex flex-wrap items-center justify-between gap-x-8 gap-y-4 rounded-panel bg-panel p-6 sm:p-8"
    >
      <div className="flex max-w-xl flex-col gap-2">
        <h2 id="next" className="font-semibold text-2xl tracking-tight">
          {c.blocksTitle}
        </h2>
        <p className="text-pretty text-muted-foreground leading-relaxed">{c.blocksLead}</p>
      </div>
      <Link href={to("/components#blocks")} className={buttonClass({ tone: "ink", size: "xl" })}>
        {c.seeBlocks}
      </Link>
    </section>
  )
}
