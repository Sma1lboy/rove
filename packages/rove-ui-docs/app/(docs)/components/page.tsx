import { Catalog } from "@/components/catalog"
import { CopyButton } from "@/components/site/copy-button"
import { SitePage } from "@/components/site/docs-page"
import { CATALOG, COMPONENTS } from "@/lib/catalog"
import { SITE } from "@/lib/links"
import type { Metadata } from "next"

const DESCRIPTION = `${COMPONENTS.length} components. Open one for its examples, its props and the command that installs it.`

export const metadata: Metadata = {
  title: "Components",
  description: DESCRIPTION,
  alternates: { canonical: `${SITE}/components`, types: { "text/markdown": `${SITE}/components.md` } },
}

export default function ComponentsPage() {
  return (
    <SitePage
      toc={CATALOG.map((group) => ({ title: group.title, url: `#${group.id}`, depth: 2 }))}
      title="Components"
      description={DESCRIPTION}
      actions={<CopyButton label="Copy Markdown" url="/components.md" />}
    >
      <Catalog groups={CATALOG} />
    </SitePage>
  )
}
