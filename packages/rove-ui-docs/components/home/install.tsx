import { Command } from "@/components/site/command"
import { CopyButton } from "@/components/site/copy-button"
import { SITE } from "@/lib/links"
import { buttonClass } from "@sma1lboy/rove-ui/button.tsx"
import Link from "next/link"

const REGISTRY = `"registries": {
  "@rove": "${SITE}/r/{name}.json"
}`

export function Install() {
  return (
    <section
      aria-labelledby="install"
      className="dark grid gap-8 rounded-panel bg-panel p-6 text-foreground sm:p-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]"
    >
      <div className="flex flex-col items-start gap-4">
        <h2 id="install" className="font-semibold text-2xl tracking-tight sm:text-3xl">
          Two steps to install
        </h2>
        <p className="max-w-sm text-pretty text-muted-foreground leading-relaxed">
          You need React 19, Tailwind CSS v4 and a components.json. Components take the colours of the shadcn theme you
          already have.
        </p>
        <div className="flex flex-wrap gap-2.5">
          <Link href="/installation" className={buttonClass({ tone: "ink", size: "xl" })}>
            Installation
          </Link>
          <Link href="/theming" className={buttonClass({ size: "xl" })}>
            Theming
          </Link>
        </div>
      </div>
      <ol className="flex min-w-0 flex-col gap-6">
        <li className="flex min-w-0 flex-col gap-2">
          <p className="font-medium">1. Add the registry to components.json</p>
          <div className="relative rounded-overlay bg-canvas">
            <pre className="fade-end mr-12 overflow-x-auto px-4 py-3.5 font-mono text-body leading-relaxed scrollbar-none">
              {REGISTRY}
            </pre>
            <CopyButton
              label="Copy"
              bare
              tone="neutral"
              text={REGISTRY}
              className="absolute! top-2 right-2 size-8 p-0! touch:size-10 narrow:size-10"
            />
          </div>
        </li>
        <li className="flex min-w-0 flex-col gap-2">
          <p className="font-medium">2. Add the components you want</p>
          <Command run="add @rove/button @rove/menu" className="bg-canvas!" />
        </li>
      </ol>
    </section>
  )
}
