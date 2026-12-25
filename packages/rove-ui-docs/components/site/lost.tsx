"use client"
import { Button, buttonClass } from "@sma1lboy/rove-ui/button.tsx"
import { CelestialPlate } from "@sma1lboy/rove-ui/celestial.tsx"
import { useSearchContext } from "fumadocs-ui/contexts/search"
import { useLang } from "@/lib/use-lang"
import Link from "next/link"

export function Lost() {
  const { setOpenSearch } = useSearchContext()
  const { t, to } = useLang()
  return (
    <section className="flex flex-col items-center gap-5 py-16 text-center sm:py-24">
      <CelestialPlate scene="comet" className="w-80 max-w-full sm:w-96" />
      <h1 className="font-semibold text-3xl tracking-tight sm:text-4xl">{t.lostTitle}</h1>
      <p className="max-w-md text-pretty text-muted-foreground leading-relaxed">
        {t.lostBody}
      </p>
      <div className="flex flex-wrap justify-center gap-2.5">
        <Button tone="primary" size="xl" onClick={() => setOpenSearch(true)}>
          {t.search}
        </Button>
        <Link href={to("/components")} className={buttonClass({ tone: "raised", size: "xl" })}>
          {t.browse}
        </Link>
      </div>
    </section>
  )
}
