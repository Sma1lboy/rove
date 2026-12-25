import { DocsContainer, DocsSidebar } from "@/components/site/docs-slots"
import { SiteHeader } from "@/components/site/header"
import { source } from "@/lib/source"
import { DocsLayout } from "fumadocs-ui/layouts/docs"
import { SidebarProvider, SidebarTrigger, useSidebar } from "fumadocs-ui/layouts/docs/slots/sidebar"

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <DocsLayout
      tree={source.getPageTree()}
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
