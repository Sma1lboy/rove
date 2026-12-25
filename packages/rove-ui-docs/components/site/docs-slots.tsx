"use client"
import { DocsNav } from "@/components/site/docs-nav"
import { useLang } from "@/lib/use-lang"
import { buttonClass } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { useActiveAnchor, useTOCItems } from "fumadocs-ui/components/toc"
import { useFooterItems } from "fumadocs-ui/utils/use-footer-items"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { type ComponentProps, useEffect, useRef } from "react"

const FADE =
  "[mask-image:linear-gradient(to_bottom,transparent,black_1.5rem,black_calc(100%-2.5rem),transparent)] overscroll-contain scrollbar-none"
const BESIDE = `sticky top-16 h-[calc(100dvh-4rem)] overflow-y-auto pt-8 pb-10 ${FADE}`

export function DocsContainer({ children, className: _, style: __, ...props }: ComponentProps<"div">) {
  return (
    <div
      id="nd-docs-layout"
      {...props}
      className="mx-auto grid w-full max-w-360 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[auto_auto_1fr] [--fd-docs-row-2:4rem] [grid-template-areas:'header''toc-popover''main'] md:grid-cols-[15.25rem_minmax(0,1fr)] md:[grid-template-areas:'header_header''sidebar_toc-popover''sidebar_main'] xl:grid-cols-[15.75rem_minmax(0,1fr)_auto] xl:[grid-template-areas:'header_header_header''sidebar_toc-popover_toc-popover''sidebar_main_toc']"
    >
      {children}
    </div>
  )
}

export function DocsSidebar() {
  const box = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = box.current
    const on = el?.querySelector<HTMLElement>("[aria-current]")
    if (el && on && on.offsetTop > el.clientHeight - 80) el.scrollTop = on.offsetTop - el.clientHeight / 2
  }, [])
  const { t } = useLang()
  return (
    <aside ref={box} id="nd-sidebar" className={`${BESIDE} pr-2 pl-3 [grid-area:sidebar] max-md:hidden`}>
      <nav aria-label={t.documentation} className="relative flex flex-col gap-6">
        <DocsNav />
      </nav>
    </aside>
  )
}

export function PageContainer({ children, className: _, ...props }: ComponentProps<"article">) {
  return (
    <main className="min-w-0 [grid-area:main]">
      <article
        id="nd-page"
        {...props}
        className="mx-auto flex w-full max-w-4xl flex-col px-4 pt-6 pb-24 md:px-6 md:pt-8 xl:px-8"
      >
        {children}
      </article>
    </main>
  )
}

export function PageToc() {
  const items = useTOCItems()
  const active = useActiveAnchor()
  const { t } = useLang()
  if (items.length === 0) return null
  return (
    <aside id="nd-toc" className={`${BESIDE} w-55 pr-6 pl-2 [grid-area:toc] max-xl:hidden`}>
      <nav aria-labelledby="toc-title" className="flex flex-col gap-0.5">
        <h2 id="toc-title" className="pb-1.5 font-medium text-meta text-subtle-foreground">
          {t.onThisPage}
        </h2>
        <div className="relative flex flex-col gap-0.5 before:absolute before:inset-y-0 before:left-0 before:w-px before:bg-border/60">
          {items.map((item) => (
            <a
              key={item.url}
              href={item.url}
              aria-current={item.url === `#${active}` ? "location" : undefined}
              className={`relative py-1 text-meta text-muted-foreground transition-colors duration-120 before:absolute before:inset-y-1 before:left-0 before:w-0.5 before:rounded-control before:bg-foreground before:opacity-0 before:transition-opacity before:duration-120 hover:text-foreground aria-[current=location]:font-medium aria-[current=location]:text-foreground aria-[current=location]:before:opacity-100 motion-reduce:transition-none motion-reduce:before:transition-none ${item.depth > 2 ? "pl-6" : "pl-3"}`}
            >
              {item.title}
            </a>
          ))}
        </div>
      </nav>
    </aside>
  )
}

export function PageTurn() {
  const items = useFooterItems()
  const path = usePathname()
  const { t } = useLang()
  const here = path.replace(/\.html$/, "")
  const at = items.findIndex((item) => item.url === here)
  const before = items[at - 1]
  const after = at < 0 ? undefined : items[at + 1]
  const link = `${buttonClass({ tone: "raised", size: "xl" })} gap-2`
  return (
    <nav aria-label={t.turn} className="mt-16 flex flex-wrap items-center justify-between gap-3">
      {before && (
        <Link href={before.url} className={link}>
          <Icon name="arrow-left" size="md" className="text-subtle-foreground" />
          {before.name}
        </Link>
      )}
      {after && (
        <Link href={after.url} className={`${link} ml-auto`}>
          {after.name}
          <Icon name="arrow-right" size="md" className="text-subtle-foreground" />
        </Link>
      )}
    </nav>
  )
}
