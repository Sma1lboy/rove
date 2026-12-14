import { Example, PageLinks, Preview } from "@/components/preview"
import { ThemeBuilder } from "@/components/theme-builder"
import { source } from "@/lib/source"
import { Step, Steps } from "fumadocs-ui/components/steps"
import { Tab, Tabs } from "fumadocs-ui/components/tabs"
import { TypeTable } from "fumadocs-ui/components/type-table"
import { DocsBody, DocsDescription, DocsPage, DocsTitle } from "fumadocs-ui/layouts/docs/page"
import defaultMdxComponents from "fumadocs-ui/mdx"
import type { Metadata } from "next"
import { notFound } from "next/navigation"

export default async function Page(props: PageProps<"/[...slug]">) {
  const page = source.getPage((await props.params).slug)
  if (!page) notFound()
  const MDX = page.data.body
  return (
    <DocsPage toc={page.data.toc} full={page.data.full}>
      <DocsTitle>{page.data.title}</DocsTitle>
      <DocsDescription>{page.data.description}</DocsDescription>
      <DocsBody>
        <MDX
          components={{
            ...defaultMdxComponents,
            Example,
            PageLinks,
            Preview,
            Step,
            Steps,
            Tab,
            Tabs,
            ThemeBuilder,
            TypeTable,
          }}
        />
      </DocsBody>
    </DocsPage>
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
    alternates: { canonical: `https://ui.rove.run${page.url}` },
  }
}
