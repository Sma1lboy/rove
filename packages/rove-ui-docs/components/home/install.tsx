"use client"
import { Command } from "@/components/site/command"
import { CopyButton } from "@/components/site/copy-button"
import { SITE } from "@/lib/links"
import { useLang } from "@/lib/use-lang"
import { buttonClass } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import Link from "next/link"

const REGISTRY = `"registries": {
  "@rove": "${SITE}/r/{name}.json"
}`

export function Install() {
  const { t: { site: c }, to } = useLang()
  return (
    <section
      aria-labelledby="install"
      className="reveal dark grid gap-8 rounded-panel bg-panel p-6 text-foreground sm:p-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]"
    >
      <div className="flex flex-col items-start gap-4">
        <h2 id="install" className="font-semibold text-3xl tracking-tight sm:text-4xl">
          {c.installTitle}
        </h2>
        <p className="max-w-sm text-pretty text-muted-foreground leading-relaxed">{c.installLead}</p>
        <div className="flex flex-wrap gap-2.5">
          <Link href={to("/installation")} className={buttonClass({ tone: "ink", size: "xl" })}>
            {c.installation}
          </Link>
          <Link href={to("/theming")} className={buttonClass({ size: "xl" })}>
            {c.theming}
          </Link>
        </div>
      </div>
      <ol className="flex min-w-0 flex-col gap-6">
        <li className="flex min-w-0 flex-col gap-2">
          <p className="font-medium">{c.installStep1}</p>
          <div className="relative rounded-overlay bg-canvas">
            <pre className="fade-end mr-12 overflow-x-auto touch:mr-14 narrow:mr-14 px-4 py-3.5 font-mono text-body leading-relaxed scrollbar-none max-sm:whitespace-pre-wrap max-sm:break-all max-sm:[mask-image:none]">
              {REGISTRY}
            </pre>
            <CopyButton label={c.copy} bare tone="neutral" text={REGISTRY} className="absolute! top-2 right-2" />
          </div>
        </li>
        <li className="flex min-w-0 flex-col gap-2">
          <p className="font-medium">{c.installStep2}</p>
          <Command run="add @rove/button @rove/menu" className="bg-canvas!" />
        </li>
      </ol>
    </section>
  )
}

const ICONS = ["terminal", "palette", "folder", "code"] as const

export function Compat() {
  const { t: { site: c } } = useLang()
  return (
    <section aria-labelledby="compat" className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h2 id="compat" className="font-semibold text-3xl tracking-tight sm:text-4xl">
          {c.compatTitle}
        </h2>
        <p className="max-w-xl text-pretty text-muted-foreground leading-relaxed">{c.compatLead}</p>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {c.fits.map((fit, i) => (
          <li key={fit.title} className="reveal flex flex-col gap-3 rounded-panel bg-panel p-5">
            <span className="grid size-9 place-items-center rounded-control bg-control text-foreground">
              <Icon name={ICONS[i] ?? "code"} size="md" />
            </span>
            <h3 className="font-semibold text-title">{fit.title}</h3>
            <p className="text-pretty text-body text-muted-foreground leading-relaxed">{fit.text}</p>
          </li>
        ))}
      </ul>
    </section>
  )
}
