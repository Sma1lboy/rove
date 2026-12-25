import type { ReactNode } from "react"

export const FACTS =
  "m-0 grid grid-cols-[fit-content(45%)_minmax(0,1fr)] items-baseline gap-x-5 gap-y-2 text-meta leading-[1.5]"
export const FACT_TERM = "text-subtle-foreground"
export const factClass = (warn: boolean, quiet = false): string =>
  `m-0 wrap-anywhere ${warn ? "text-warning" : quiet ? "text-muted-foreground" : "text-foreground"}`

export function Facts({ children }: { children: ReactNode }) {
  return <dl className={FACTS}>{children}</dl>
}

export function Fact({ term, warn = false, children }: { term: string; warn?: boolean; children: ReactNode }) {
  return (
    <>
      <dt className={FACT_TERM}>{term}</dt>
      <dd className={`${factClass(warn)} flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1`}>{children}</dd>
    </>
  )
}
