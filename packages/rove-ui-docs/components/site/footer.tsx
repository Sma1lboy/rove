"use client"
import icon from "@/app/icon.svg"
import { PAGES } from "@/components/site/pages"
import { REPO } from "@/lib/links"
import { useLang } from "@/lib/use-lang"
import Link from "next/link"

const LINK = "hover:text-foreground transition-colors duration-120 motion-reduce:transition-none touch:py-2"

export function SiteFooter() {
  const { t, to } = useLang()
  return (
    <footer className="mx-auto mt-24 flex w-full max-w-300 flex-wrap items-center justify-between gap-x-8 gap-y-4 px-4 pt-4 pb-10 text-body text-muted-foreground sm:px-6">
      <p className="flex items-center gap-2.5">
        <img src={icon.src} alt="" width={22} height={22} className="size-5.5" />
        <span className="font-semibold text-foreground">Rove UI</span>
        <span>
          {t.footerNote}{" "}
          <a href="https://rove.run" className={LINK}>
            Rove
          </a>
          .
        </span>
      </p>
      <nav aria-label="Footer" className="flex flex-wrap gap-x-5 gap-y-2">
        {PAGES.map((page) => (
          <Link key={page.url} href={to(page.url)} className={LINK}>
            {t[page.text]}
          </Link>
        ))}
        <a href="/llms.txt" className={LINK}>
          llms.txt
        </a>
        <a href="/r/registry.json" className={LINK}>
          registry.json
        </a>
        <a href={REPO} className={LINK}>
          GitHub
        </a>
      </nav>
    </footer>
  )
}
