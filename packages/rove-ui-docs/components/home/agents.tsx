"use client"
import { CopyButton } from "@/components/site/copy-button"
import { SITE } from "@/lib/links"
import { useLang } from "@/lib/use-lang"

const FILES = ["/llms.txt", "/llms-full.txt", "/r/registry.json"] as const

export function Agents() {
  const { t: { site: c } } = useLang()
  const ask = c.agentsAsk(SITE)
  return (
    <section aria-labelledby="agents" className="grid gap-3 lg:grid-cols-2">
      <div className="reveal flex flex-col items-start gap-4 rounded-panel bg-panel p-6 sm:p-8">
        <h2 id="agents" className="font-semibold text-3xl tracking-tight sm:text-4xl">
          {c.agentsTitle}
        </h2>
        <p className="text-pretty text-muted-foreground leading-relaxed">{c.agentsLead}</p>
        <p className="w-full rounded-overlay bg-control px-4 py-3 font-mono text-body leading-relaxed">{ask}</p>
        <CopyButton label={c.copyPrompt} text={ask} tone="neutral" />
      </div>
      <ul className="flex flex-col gap-3">
        {FILES.map((path, i) => (
          <li
            key={path}
            className="reveal flex flex-1 items-center justify-between gap-4 rounded-panel bg-panel px-6 py-4 sm:px-8"
          >
            <span className="flex min-w-0 flex-col gap-1">
              <a
                href={path}
                className="rounded-control font-medium font-mono text-title hover:text-primary focus-visible:outline-1 focus-visible:outline-offset-4 focus-visible:outline-ring"
              >
                {path.split("/").at(-1)}
              </a>
              <span className="text-body text-muted-foreground leading-normal">{c.files[i]}</span>
            </span>
            <CopyButton label={c.copyAddress(path)} bare tone="neutral" text={`${SITE}${path}`} />
          </li>
        ))}
      </ul>
    </section>
  )
}
