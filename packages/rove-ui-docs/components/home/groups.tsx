import { CARD_LINK } from "@/components/catalog"
import { Icon } from "@/components/site/icon"
import { Thumb } from "@/components/thumbs"
import type { CatalogGroup } from "@/lib/catalog"
import Link from "next/link"

export function Groups({ groups, count }: { groups: readonly CatalogGroup[]; count: number }) {
  return (
    <section aria-labelledby="groups" className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <h2 id="groups" className="font-semibold text-2xl tracking-tight sm:text-3xl">
          {count} components in {groups.length} groups
        </h2>
        <Link
          href="/components"
          className="inline-flex items-center gap-1.5 font-medium text-muted-foreground transition-colors duration-120 hover:text-foreground motion-reduce:transition-none"
        >
          See them all <Icon name="arrow-right" size="md" />
        </Link>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {groups.map((group) => (
          <li
            key={group.id}
            className="relative flex min-w-0 flex-col rounded-panel bg-panel transition-[background-color,scale] duration-120 ease-out hover:bg-[color-mix(in_oklab,var(--panel),var(--foreground)_2.5%)] active:scale-99 motion-reduce:transition-none motion-reduce:active:scale-none"
          >
            <Thumb name={group.items[0]?.name ?? ""} className="h-40 px-4 pt-3" />
            <div className="flex flex-col gap-1.5 px-5 pt-3 pb-5">
              <h3 className="flex items-baseline gap-2 font-semibold text-title">
                <Link href={`/components#${group.id}`} className={CARD_LINK}>
                  {group.title}
                </Link>
                <span className="font-mono font-normal text-meta text-subtle-foreground">{group.items.length}</span>
              </h3>
              <p className="line-clamp-2 text-meta text-muted-foreground leading-normal">
                {group.items.map((item) => item.title).join(", ")}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
