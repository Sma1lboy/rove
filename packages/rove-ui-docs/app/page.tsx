import { HomeExamples } from "@/components/home-examples"
import { baseOptions } from "@/lib/layout.shared"
import { buttonClass } from "@sma1lboy/rove-ui/button.tsx"
import { HomeLayout } from "fumadocs-ui/layouts/home"
import type { Metadata } from "next"
import Link from "next/link"

export const metadata: Metadata = {
  title: "Rove UI — your first ADE UI components",
  alternates: { canonical: "https://ui.rove.run" },
}

const LINKS = [
  { text: "Docs", url: "/introduction" },
  { text: "Components", url: "/components/button" },
  { text: "Theme builder", url: "/theme-builder" },
]

export default function Home() {
  return (
    <HomeLayout {...baseOptions()} links={LINKS}>
      <section className="mx-auto flex w-full max-w-6xl flex-col items-center gap-5 px-4 pt-16 pb-10 text-center sm:pt-24">
        <h1 className="max-w-4xl text-balance font-semibold text-4xl sm:text-6xl">
          Your first ADE UI components
        </h1>
        <p className="max-w-2xl text-balance text-fd-muted-foreground text-lg">
          The session lists, agent status lines, dialogs and settings rows that Rove runs on every day. The shadcn CLI
          copies their source into your project, and from then on the files are yours.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Link href="/installation" className={buttonClass({ tone: "primary", size: "lg" })}>
            Get started
          </Link>
          <Link href="/components/button" className={buttonClass({ size: "lg" })}>
            See the components
          </Link>
        </div>
        <code className="rounded-md border border-fd-border bg-fd-card px-3 py-1.5 font-mono text-fd-muted-foreground text-meta">
          npx shadcn@latest add @rove/button
        </code>
      </section>
      <section className="mx-auto w-full max-w-6xl px-4 pb-24">
        <HomeExamples />
      </section>
    </HomeLayout>
  )
}
