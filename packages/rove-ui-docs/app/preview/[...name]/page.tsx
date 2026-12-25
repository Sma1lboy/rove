import { DEMOS } from "@/components/demos.generated"
import { Frame } from "@/components/site/frame"
import type { Metadata } from "next"

export const metadata: Metadata = { title: "Example", robots: { index: false } }

export default async function Page(props: PageProps<"/preview/[...name]">) {
  return <Frame name={(await props.params).name.join("/")} />
}

export function generateStaticParams() {
  return Object.keys(DEMOS).map((name) => ({ name: name.split("/") }))
}
