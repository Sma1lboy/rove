import { readdirSync } from "node:fs"
import { join } from "node:path"
import { Frame } from "@/components/site/frame"
import type { Metadata } from "next"

export const metadata: Metadata = { title: "Example", robots: { index: false } }

export default async function Page(props: PageProps<"/preview/[...name]">) {
  return <Frame name={(await props.params).name.join("/")} />
}

export function generateStaticParams() {
  const root = join(process.cwd(), "components/demos")
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? readdirSync(join(root, entry.name))
          .filter((file) => file.endsWith(".tsx"))
          .map((file) => ({ name: [entry.name, file.replace(".tsx", "")] }))
      : entry.name.endsWith(".tsx")
        ? [{ name: [entry.name.replace(".tsx", "")] }]
        : [],
  )
}
