"use client"
import { Button, buttonClass } from "@sma1lboy/rove-ui/button.tsx"
import { CelestialPlate } from "@sma1lboy/rove-ui/celestial.tsx"
import { useSearchContext } from "fumadocs-ui/contexts/search"
import Link from "next/link"

export function Lost() {
  const { setOpenSearch } = useSearchContext()
  return (
    <section className="flex flex-col items-center gap-5 py-16 text-center sm:py-24">
      <CelestialPlate scene="comet" className="w-80 max-w-full sm:w-96" />
      <h1 className="font-semibold text-3xl tracking-tight sm:text-4xl">There is no page here</h1>
      <p className="max-w-md text-pretty text-muted-foreground leading-relaxed">
        The address may have a typo, or the component was renamed. Search for it, or look through the whole list.
      </p>
      <div className="flex flex-wrap justify-center gap-2.5">
        <Button tone="primary" size="xl" onClick={() => setOpenSearch(true)}>
          Search
        </Button>
        <Link href="/components" className={buttonClass({ tone: "raised", size: "xl" })}>
          Browse components
        </Link>
      </div>
    </section>
  )
}
