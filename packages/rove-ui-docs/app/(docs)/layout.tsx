import { DocsShell } from "@/components/site/docs-shell"
import { source } from "@/lib/source"

export default function Layout({ children }: { children: React.ReactNode }) {
  return <DocsShell trees={{ en: source.getPageTree("en"), zh: source.getPageTree("zh") }}>{children}</DocsShell>
}
