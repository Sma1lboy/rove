import { PAGES } from "@/components/showcase"
import { ExampleFrame } from "@/components/showcase/frame"
import { EXAMPLES } from "@/components/showcase/ids"
import { SITE_COPY } from "@/lib/site-copy"
import type { Metadata } from "next"
import { notFound } from "next/navigation"

export function generateStaticParams() {
  return EXAMPLES.map((example) => ({ example: example.id }))
}

export async function generateMetadata(props: PageProps<"/showcase/[example]">): Promise<Metadata> {
  const { example } = await props.params
  return { title: SITE_COPY.en.exampleFrame(SITE_COPY.en.examples[example]?.[0] ?? ""), robots: { index: false } }
}

export default async function Example(props: { params: Promise<{ example: string }> }) {
  const { example } = await props.params
  const Page = EXAMPLES.some((one) => one.id === example) ? PAGES[example as keyof typeof PAGES] : undefined
  if (!Page) notFound()
  return (
    <ExampleFrame>
      <Page />
    </ExampleFrame>
  )
}
