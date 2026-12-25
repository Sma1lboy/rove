import { MDX_COMPONENTS } from "@/components/mdx"
import { CopyButton } from "@/components/site/copy-button"
import { SitePage } from "@/components/site/docs-page"
import { Icon } from "@/components/site/icon"
import { CATALOG, COMPONENTS } from "@/lib/catalog"
import { SITE, SOURCE } from "@/lib/links"
import { source } from "@/lib/source"
import { ROOMY_HIT, buttonClass } from "@sma1lboy/rove-ui/button.tsx"
import { DocsBody } from "fumadocs-ui/layouts/docs/page"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"

const ACTION = `${buttonClass({ tone: "raised", size: "lg" })} gap-1.5`

export default async function Page(props: PageProps<"/[...slug]">) {
  const page = source.getPage((await props.params).slug)
  if (!page) notFound()
  const [folder, name] = page.slugs
  const item = folder === "components" ? COMPONENTS.find((one) => one.name === name) : undefined
  const group = CATALOG.find((one) => one.items.some((each) => each.name === item?.name))
  const MDX = page.data.body
  return (
    <SitePage
      toc={page.data.toc}
      title={page.data.title}
      name={item && `@rove/${item.name}`}
      description={page.data.description}
      crumbs={
        group && (
          <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-body text-muted-foreground">
            <Link href="/components" className={`${ROOMY_HIT} hover:text-foreground`}>
              Components
            </Link>
            <Icon name="chevron-right" size="xs" className="text-subtle-foreground" />
            <Link href={`/components#${group.id}`} className={`${ROOMY_HIT} hover:text-foreground`}>
              {group.title}
            </Link>
          </nav>
        )
      }
      actions={
        <>
          <CopyButton label="Copy Markdown" url={`${page.url}.md`} />
          {item && (
            <>
              <a href={`/r/${item.name}.json`} className={ACTION}>
                Registry JSON
              </a>
              <a href={`${SOURCE}/${item.files?.[0]?.path}`} className={ACTION}>
                Source
              </a>
            </>
          )}
        </>
      }
    >
      <DocsBody>
        <MDX components={MDX_COMPONENTS} />
      </DocsBody>
    </SitePage>
  )
}

export async function generateStaticParams() {
  return source.generateParams()
}

export async function generateMetadata(props: PageProps<"/[...slug]">): Promise<Metadata> {
  const page = source.getPage((await props.params).slug)
  if (!page) notFound()
  return {
    title: page.data.title,
    description: page.data.description,
    alternates: { canonical: `${SITE}${page.url}`, types: { "text/markdown": `${SITE}${page.url}.md` } },
  }
}
