"use client"
import { inline } from "@/lib/inline"
import { useLang } from "@/lib/use-lang"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import Link from "next/link"
import { Fragment, type ReactNode } from "react"

export function WhenTo({ use, avoid }: { use: string; avoid: string }) {
  const { t } = useLang()
  const sides = [
    { text: use, label: t.use, icon: "check", tint: "bg-success/12 text-success" },
    { text: avoid, label: t.avoid, icon: "close", tint: "bg-destructive/10 text-destructive" },
  ] as const
  return (
    <dl className="not-prose my-6 grid gap-3 sm:grid-cols-2">
      {sides
        .filter((side) => side.text)
        .map((side) => (
          <div key={side.label} className="flex flex-col gap-2 rounded-panel bg-panel p-5">
            <dt className="flex items-center gap-2 font-medium text-body">
              <span className={`grid size-5 flex-none place-items-center rounded-control ${side.tint}`}>
                <Icon name={side.icon} size="xs" />
              </span>
              {side.label}
            </dt>
            <dd className="m-0 text-pretty text-body text-muted-foreground leading-relaxed">{inline(side.text)}</dd>
          </div>
        ))}
    </dl>
  )
}

const KEY =
  "inline-flex min-h-6 min-w-6 items-center justify-center rounded-[calc(var(--radius-item)_-_0.25rem)] bg-control px-1.5 font-mono text-meta text-foreground"

export function Keys({ rows }: { rows: readonly (readonly [string, string])[] }) {
  const { t } = useLang()
  return (
    <table className="not-prose my-4 w-full border-separate border-spacing-0 rounded-panel bg-panel p-1 text-body">
      <thead>
        <tr className="text-left text-meta text-subtle-foreground">
          <th scope="col" className="w-[46%] py-2 pr-1 pl-4 sm:w-2/5 sm:pr-4 font-medium">
            {t.key}
          </th>
          <th scope="col" className="px-4 py-2 font-medium">
            {t.does}
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([keys, does]) => (
          <tr key={keys} className="group/row">
            <td className="rounded-l-item py-2 pr-1 pl-4 sm:pr-4 align-top group-hover/row:bg-accent">
              <span className="flex flex-wrap items-center gap-x-1 gap-y-1.5">
                {keys.split(" / ").map((group, at) => (
                  <span key={group} className="inline-flex items-center gap-1 whitespace-nowrap">
                    {at > 0 && <span className="text-subtle-foreground">/</span>}
                    {group.split("+").map((held, n) => (
                      <Fragment key={held}>
                        {n > 0 && <span className="text-subtle-foreground">+</span>}
                        {(held.match(/Page Up|Page Down|\S+/g) ?? []).map((part) => (
                          <kbd key={part} className={KEY}>
                            {part}
                          </kbd>
                        ))}
                      </Fragment>
                    ))}
                  </span>
                ))}
              </span>
            </td>
            <td className="rounded-r-item px-4 py-2 text-muted-foreground leading-relaxed group-hover/row:bg-accent">
              {does}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function Related({ items }: { items: readonly { name: string; title: string; description: string }[] }) {
  const { to } = useLang()
  return (
    <ul className="not-prose my-4 grid list-none gap-3 p-0 sm:grid-cols-2">
      {items.map((item) => (
        <li
          key={item.name}
          className="group relative flex flex-col gap-1 rounded-panel bg-panel p-5 sm:last:odd:col-span-2 transition-[background-color,scale] duration-120 ease-out hover:bg-[color-mix(in_oklab,var(--panel),var(--foreground)_2.5%)] active:scale-99 motion-reduce:transition-none motion-reduce:active:scale-none"
        >
          <Link
            href={to(`/components/${item.name}`)}
            className="flex items-center justify-between gap-2 font-medium text-title after:absolute after:inset-0 after:rounded-panel after:content-[''] focus-visible:outline-none focus-visible:after:outline-1 focus-visible:after:outline-offset-1 focus-visible:after:outline-ring"
          >
            {item.title}
            <Icon
              name="arrow-right"
              className="text-subtle-foreground transition-transform duration-120 ease-out group-hover:translate-x-0.5 motion-reduce:transition-none"
            />
          </Link>
          <p className="m-0 line-clamp-2 text-pretty text-body text-muted-foreground leading-relaxed">
            {inline(item.description)}
          </p>
        </li>
      ))}
    </ul>
  )
}

export function ByHand({ children }: { children: ReactNode }) {
  const { t } = useLang()
  return (
    <details className="group fold-ease mt-2">
      <summary className="not-prose inline-flex min-h-8 cursor-pointer list-none items-center gap-1.5 rounded-control px-3 font-medium text-body text-muted-foreground transition-colors duration-120 hover:bg-control hover:text-foreground focus-visible:outline-1 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
        <Chevron right className="group-open:rotate-0" />
        {t.byHand}
      </summary>
      <div className="pt-4 pl-2">{children}</div>
    </details>
  )
}
