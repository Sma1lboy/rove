import { HomeExamples } from "@/components/home-examples"
import { GlyphStrip, Planet } from "@/components/home-hero"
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
      <section className="mx-auto grid w-full max-w-6xl items-center gap-8 px-4 pt-10 pb-10 sm:pt-16 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <Planet className="order-first w-64 max-w-full justify-self-center sm:w-80 lg:order-last lg:w-full" />
        <div className="flex flex-col items-start gap-5">
          <span className="font-mono text-meta">
            <span className="text-primary">[</span> rove <span className="text-primary">]</span> ui
          </span>
          <h1 className="max-w-2xl text-balance font-semibold text-4xl sm:text-6xl">Your first ADE UI components</h1>
          <p className="max-w-xl text-fd-muted-foreground text-lg">
            The session lists, agent status lines, dialogs and settings rows that Rove runs on every day. The shadcn CLI
            copies their source into your project, and from then on the files are yours.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/installation" className={buttonClass({ tone: "primary", size: "lg" })}>
              Get started
            </Link>
            <Link href="/components/button" className={buttonClass({ size: "lg" })}>
              See the components
            </Link>
          </div>
          <code className="font-mono text-fd-muted-foreground text-meta">
            <span className="text-primary">$</span> npx shadcn@latest add @rove/button
          </code>
        </div>
      </section>
      <section className="mx-auto w-full max-w-6xl px-4 pb-10">
        <GlyphStrip />
      </section>
      <section className="mx-auto w-full max-w-6xl px-4 pb-24">
        <HomeExamples />
      </section>
    </HomeLayout>
  )
}
