"use client"
import type { Trees } from "@/components/provider"
import { DocsContainer, DocsSidebar } from "@/components/site/docs-slots"
import { SiteHeader } from "@/components/site/header"
import { useLang } from "@/lib/use-lang"
import { DocsLayout } from "fumadocs-ui/layouts/docs"
import { SidebarProvider, SidebarTrigger, useSidebar } from "fumadocs-ui/layouts/docs/slots/sidebar"
import type { ReactNode } from "react"

export function DocsShell({ trees, children }: { trees: Trees; children: ReactNode }) {
  const { lang } = useLang()
  return (
    <DocsLayout
      tree={trees[lang]}
      slots={{
        header: SiteHeader,
        container: DocsContainer,
        sidebar: { provider: SidebarProvider, root: DocsSidebar, trigger: SidebarTrigger, useSidebar },
      }}
    >
      {children}
    </DocsLayout>
  )
}
