"use client"
import icon from "@/app/icon.svg"
import { REPO } from "@/lib/links"
import { useLang } from "@/lib/use-lang"
import Link from "next/link"

const LINK =
  "rounded-control transition-colors duration-120 hover:text-foreground focus-visible:outline-1 focus-visible:outline-offset-4 focus-visible:outline-ring motion-reduce:transition-none touch:py-2"

export function SiteFooter({ wide }: { wide?: boolean }) {
  const { t: { site: c }, to } = useLang()
  const columns = [
    {
      title: c.footStart,
      links: [
        { text: c.introduction, url: "/introduction" },
        { text: c.installation, url: "/installation" },
        { text: c.theming, url: "/theming" },
      ],
    },
    {
      title: c.footLook,
      links: [
        { text: c.components, url: "/components" },
        { text: c.themes, url: "/themes" },
        { text: c.showcase, url: "/showcase" },
      ],
    },
    {
      title: c.footAgents,
      links: [
        { text: "llms.txt", url: "/llms.txt", file: true },
        { text: "llms-full.txt", url: "/llms-full.txt", file: true },
        { text: "registry.json", url: "/r/registry.json", file: true },
      ],
    },
  ]
  return (
    <footer className="mx-auto mt-28 w-full max-w-360 px-4 pb-10 text-body text-muted-foreground sm:px-6">
      <div
        className={`mx-auto grid gap-x-10 gap-y-10 border-t-hairline border-border/60 pt-10 sm:grid-cols-[minmax(0,1fr)_auto] ${wide ? "" : "max-w-288"}`}
      >
        <div className="flex max-w-xs flex-col items-start gap-3">
          <Link href={to("/")} className={`flex items-center gap-2.5 font-semibold text-foreground text-title ${LINK}`}>
            <img src={icon.src} alt="" width={24} height={24} className="size-6" />
            Rove UI
          </Link>
          <p className="text-pretty leading-relaxed">
            {c.footLead[0]}
            <a href="https://rove.run" className={`text-foreground underline-offset-4 hover:underline ${LINK}`}>
              Rove
            </a>
            {c.footLead[1]}
          </p>
          <p>
            {c.footLicense}{" "}
            <a href={REPO} className={`text-foreground underline-offset-4 hover:underline ${LINK}`}>
              {c.footSource}
            </a>
          </p>
        </div>
        <nav aria-label={c.footer} className="grid grid-cols-2 gap-x-12 gap-y-8 sm:grid-cols-3">
          {columns.map((column) => (
            <div key={column.title} className="flex flex-col items-start gap-2.5">
              <h2 className="font-medium text-foreground">{column.title}</h2>
              {column.links.map((link) =>
                "file" in link ? (
                  <a key={link.url} href={link.url} className={`font-mono text-meta ${LINK}`}>
                    {link.text}
                  </a>
                ) : (
                  <Link key={link.url} href={to(link.url)} className={LINK}>
                    {link.text}
                  </Link>
                ),
              )}
            </div>
          ))}
        </nav>
      </div>
    </footer>
  )
}
