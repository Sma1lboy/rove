import { MDX_COMPONENTS } from "@/components/mdx"
import { CopyButton } from "@/components/site/copy-button"
import { SitePage } from "@/components/site/docs-page"
import { Icon } from "@/components/site/icon"
import { CATALOG, COMPONENTS } from "@/lib/catalog"
import { GROUPS, HTML_LANG, type Lang, UI, alternates, localHref } from "@/lib/i18n"
import { SITE, SOURCE } from "@/lib/links"
import { source } from "@/lib/source"
import { ROOMY_HIT, buttonClass } from "@sma1lboy/rove-ui/button.tsx"
import { DocsBody } from "fumadocs-ui/layouts/docs/page"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"

const ACTION = `${buttonClass({ tone: "raised", size: "lg" })} gap-1.5`

function find(slug: string[]) {
  const lang: Lang = slug[0] === "zh" ? "zh" : "en"
  const slugs = lang === "zh" ? slug.slice(1) : slug
  const page = source.getPage(slugs, lang)
  if (!page) notFound()
  return { lang, slugs, page, url: `/${slugs.join("/")}` }
}

export default async function Page(props: PageProps<"/[...slug]">) {
  const { lang, slugs, page, url } = find((await props.params).slug)
  const t = UI[lang]
  const [folder, name] = slugs
  const item = folder === "components" ? COMPONENTS.find((one) => one.name === name) : undefined
  const group = CATALOG.find((one) => one.items.some((each) => each.name === item?.name))
  const MDX = page.data.body
  const md = `${lang === "zh" ? "/zh" : ""}${url}.md`
  return (
    <SitePage
      toc={page.data.toc}
      title={page.data.title}
      name={item && `@rove/${item.name}`}
      description={page.data.description}
      crumbs={
        group && (
          <nav aria-label={t.breadcrumb} className="flex items-center gap-2 text-body text-muted-foreground">
            <Link href={localHref(lang, "/components")} className={`${ROOMY_HIT} hover:text-foreground`}>
              {t.components}
            </Link>
            <Icon name="chevron-right" size="xs" className="text-subtle-foreground" />
            <Link
              href={`${localHref(lang, "/components")}#${group.id}`}
              className={`${ROOMY_HIT} hover:text-foreground`}
            >
              {lang === "zh" ? (GROUPS[group.id] ?? group.title) : group.title}
            </Link>
          </nav>
        )
      }
      actions={
        <>
          <CopyButton label={t.copyMarkdown} url={md} />
          {item && (
            <>
              <a href={`/r/${item.name}.json`} className={ACTION}>
                {t.registryJson}
              </a>
              <a href={`${SOURCE}/${item.files?.[0]?.path}`} className={ACTION}>
                {t.source}
              </a>
            </>
          )}
        </>
      }
    >
      <DocsBody lang={HTML_LANG[lang]}>
        <MDX components={MDX_COMPONENTS} />
      </DocsBody>
    </SitePage>
  )
}

export async function generateStaticParams() {
  return source.generateParams().map(({ slug, lang }) => ({ slug: lang === "zh" ? ["zh", ...slug] : slug }))
}

export async function generateMetadata(props: PageProps<"/[...slug]">): Promise<Metadata> {
  const { lang, page, url } = find((await props.params).slug)
  return {
    title: page.data.title,
    description: page.data.description,
    alternates: alternates(lang, url),
  }
}
