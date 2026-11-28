import type { ReactNode } from "react"
import { ENG_FACT_TERM, engFactClass } from "./settings.ts"

/** A fact in a settings card's table (inside `ENG_FACTS`): the term in the subtle column, its value and any links after it. */
export function Fact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <>
      <dt className={ENG_FACT_TERM}>{term}</dt>
      <dd className={`${engFactClass(false)} flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-1`}>{children}</dd>
    </>
  )
}
