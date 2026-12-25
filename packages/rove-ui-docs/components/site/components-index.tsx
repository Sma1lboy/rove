import { Catalog } from "@/components/catalog"
import { CopyButton } from "@/components/site/copy-button"
import { SitePage } from "@/components/site/docs-page"
import { CATALOG, COMPONENTS } from "@/lib/catalog"
import { GROUPS, type Lang, UI, alternates } from "@/lib/i18n"
import type { Metadata } from "next"

const GROUPS_SHOWN = CATALOG.filter((group) => group.items.length > 0)

export const componentsMetadata = (lang: Lang): Metadata => ({
  title: UI[lang].components,
  description: UI[lang].catalogLead(COMPONENTS.length),
  alternates: alternates(lang, "/components"),
})

export function ComponentsIndex({ lang }: { lang: Lang }) {
  const t = UI[lang]
  return (
    <SitePage
      toc={GROUPS_SHOWN.map((group) => ({
        title: lang === "zh" ? (GROUPS[group.id] ?? group.title) : group.title,
        url: `#${group.id}`,
        depth: 2,
      }))}
      title={t.components}
      description={t.catalogLead(COMPONENTS.length)}
      actions={<CopyButton label={t.copyMarkdown} url={`${lang === "zh" ? "/zh" : ""}/components.md`} />}
    >
      <Catalog groups={GROUPS_SHOWN} />
    </SitePage>
  )
}
