import { type ReactNode, createContext, useContext } from "react"

export const InWall = createContext(false)
const SOURCE = "https://github.com/Sma1lboy/rove/blob/main/"

function sourceOf(from: string): string | undefined {
  const first = from.split(",")[0]?.trim() ?? ""
  if (!/^[\w./-]+\.tsx?$/.test(first)) return undefined
  return SOURCE + (first.startsWith("packages/") ? first : `packages/rove-web/src/${first}`)
}

export function Tile(props: { name: string; from: string; wide?: boolean; children: ReactNode }) {
  const wall = useContext(InWall)
  const href = sourceOf(props.from)
  const size = wall
    ? `max-h-full flex-none overflow-y-auto ${props.wide ? "w-300" : "w-150"}`
    : props.wide
      ? "sm:col-span-2"
      : ""
  return (
    <section
      data-tile={props.name}
      className={`flex min-w-0 flex-col gap-2.5 rounded-md border-hairline border-line bg-surface px-3 py-2.5 ${size}`}
    >
      <header className="flex items-baseline justify-between gap-3">
        <h2 className="m-0 font-mono text-body font-medium">
          {href ? (
            <a href={href} target="_blank" rel="noreferrer" className="text-ink no-underline hover:underline">
              {props.name}
            </a>
          ) : (
            props.name
          )}
        </h2>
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
