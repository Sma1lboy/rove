import type { ReactNode } from "react"

export function Tile(props: { name: string; from: string; wide?: boolean; children: ReactNode }) {
  return (
    <section
      data-tile={props.name}
      className={`flex min-w-0 flex-col gap-2.5 rounded-md border-hairline border-line bg-surface px-3 py-2.5 ${props.wide ? "sm:col-span-2" : ""}`}
    >
      <header className="flex items-baseline justify-between gap-3">
        <h2 className="m-0 font-mono text-body font-medium">{props.name}</h2>
        <span className="truncate font-mono text-meta text-subtle">{props.from}</span>
      </header>
      <div className="flex min-w-0 flex-wrap items-center gap-2.5">{props.children}</div>
    </section>
  )
}

export function Named({ name, children }: { name: string; children: ReactNode }) {
  return (
    <span className="inline-flex flex-col items-center gap-1 font-mono text-meta text-subtle">
      <span className="text-ink">{children}</span>
      {name}
    </span>
  )
}
