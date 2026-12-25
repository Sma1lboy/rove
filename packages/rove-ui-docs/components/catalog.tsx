"use client"
import { Thumb } from "@/components/thumbs"
import type { CatalogGroup } from "@/lib/catalog"
import { GROUPS, titled } from "@/lib/i18n"
import { useLang } from "@/lib/use-lang"
import { ToolbarSearch } from "@sma1lboy/rove-ui/toolbar-search.tsx"
import Link from "next/link"
import { useState } from "react"

export const CARD_LINK =
  "after:absolute after:inset-0 after:rounded-panel after:content-[''] focus-visible:outline-none focus-visible:after:outline-1 focus-visible:after:outline-offset-1 focus-visible:after:outline-ring"
const CARD =
  "group relative flex min-w-0 flex-col rounded-panel bg-panel transition-[background-color,scale] duration-120 ease-out hover:bg-[color-mix(in_oklab,var(--panel),var(--foreground)_2.5%)] active:scale-99 motion-reduce:transition-none motion-reduce:active:scale-none"

export function Catalog({ groups }: { groups: readonly CatalogGroup[] }) {
  const [query, setQuery] = useState("")
  const { lang, t, to } = useLang()
  const wanted = query.trim().toLowerCase()
  const shown = groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) =>
        [item.title, item.name, item.description].some((text) => text.toLowerCase().includes(wanted)),
      ),
    }))
    .filter((group) => group.items.length > 0)
  return (
    <div className="flex flex-col gap-12">
      <ToolbarSearch
        label={t.catalogSearch}
        placeholder={t.catalogHint}
        value={query}
        onChange={setQuery}
        size="form"
        className="w-full sm:max-w-md [&_input:not(:focus)]:bg-panel [&_input]:min-h-10 touch:[&_input]:min-h-11 narrow:[&_input]:min-h-11"
      />
      {shown.map((group) => (
        <section key={group.id} aria-labelledby={group.id} className="flex flex-col gap-4">
          <h2 id={group.id} className="flex scroll-mt-24 items-baseline gap-2.5 font-semibold text-xl">
            {lang === "zh" ? (GROUPS[group.id] ?? group.title) : group.title}
            <span className="font-mono font-normal text-body text-subtle-foreground">{group.items.length}</span>
          </h2>
          <ul className="flex flex-wrap gap-3">
            {group.items.map((item) => (
              <li key={item.name} className={`${CARD} min-w-[min(16rem,100%)] flex-1 basis-64 sm:max-w-[calc(50%-0.375rem)]`}>
                <Thumb name={item.name} className="h-40 px-4 pt-3" />
                <div className="flex min-w-0 flex-col gap-0.5 px-4 pt-3 pb-4">
                  <Link href={to(`/components/${item.name}`)} className={`truncate font-medium text-title ${CARD_LINK}`}>
                    {titled(lang, item.title)}
                  </Link>
                  <code className="truncate font-mono text-meta text-subtle-foreground">@rove/{item.name}</code>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <output className="text-muted-foreground empty:hidden">
        {shown.length === 0 ? t.catalogEmpty(query.trim()) : ""}
      </output>
    </div>
  )
}
