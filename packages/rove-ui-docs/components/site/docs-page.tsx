import { PageContainer, PageToc, PageTurn } from "@/components/site/docs-slots"
import { inline } from "@/lib/inline"
import { DocsPage } from "fumadocs-ui/layouts/docs/page"
import { TOCPopover, TOCProvider } from "fumadocs-ui/layouts/docs/page/slots/toc"
import type { ComponentProps, ReactNode } from "react"

export function SitePage({
  toc,
  title,
  name,
  crumbs,
  description,
  actions,
  children,
}: {
  toc: ComponentProps<typeof DocsPage>["toc"]
  title: ReactNode
  name?: string
  crumbs?: ReactNode
  description?: ReactNode
  actions?: ReactNode
  children: ReactNode
}) {
  return (
    <DocsPage
      toc={toc}
      breadcrumb={{ enabled: false }}
      tableOfContentPopover={{
        container: {
          className:
            "[&>header]:border-none! [&>header]:bg-canvas! [&>header]:shadow-[0_6px_10px_2px_var(--canvas)]! [&>header]:backdrop-blur-none!",
        },
      }}
      slots={{
        container: PageContainer,
        footer: PageTurn,
        toc: { provider: TOCProvider, main: PageToc, popover: TOCPopover },
      }}
    >
      <header className="flex flex-col gap-3 pb-8">
        {(crumbs || actions) && (
          <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-4 gap-y-3">
            {crumbs}
            {actions && <div className="flex flex-wrap items-center gap-2 max-sm:order-last sm:ml-auto">{actions}</div>}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="font-semibold text-3xl tracking-tight sm:text-4xl">{title}</h1>
          {name && (
            <code className="mt-1 rounded-control bg-panel px-3 py-1 font-mono text-meta text-muted-foreground">
              {name}
            </code>
          )}
        </div>
        {description && (
          <p className="max-w-2xl text-pretty text-base text-muted-foreground leading-relaxed">
            {typeof description === "string" ? inline(description) : description}
          </p>
        )}
      </header>
      {children}
    </DocsPage>
  )
}
