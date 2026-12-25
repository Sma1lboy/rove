import { CopyButton } from "@/components/site/copy-button"
import { SITE } from "@/lib/links"

const FILES = [
  { path: "/llms.txt", note: "Every page with one line on what it is for. Start here." },
  { path: "/llms-full.txt", note: "The guides and every component page in one file." },
  { path: "/r/registry.json", note: "Each component's files and dependencies, as JSON." },
] as const
const ASK = `Read ${SITE}/llms.txt and use Rove UI for the interface. Install what you need with the shadcn CLI.`

export function Agents() {
  return (
    <section aria-labelledby="agents" className="grid gap-3 lg:grid-cols-2">
      <div className="flex flex-col items-start gap-4 rounded-panel bg-panel p-6 sm:p-8">
        <h2 id="agents" className="font-semibold text-2xl tracking-tight sm:text-3xl">
          Let your agent install it
        </h2>
        <p className="text-pretty text-muted-foreground leading-relaxed">
          Paste this into Claude Code, Codex or whichever agent you use. The site has a Markdown copy of every page, so
          it can look up props without opening a browser.
        </p>
        <p className="w-full rounded-overlay bg-secondary px-4 py-3 font-mono text-body leading-relaxed">{ASK}</p>
        <CopyButton label="Copy the prompt" text={ASK} tone="neutral" />
      </div>
      <ul className="flex flex-col gap-3">
        {FILES.map((file) => (
          <li
            key={file.path}
            className="flex flex-1 items-center justify-between gap-4 rounded-panel bg-panel px-6 py-4 sm:px-8"
          >
            <span className="flex min-w-0 flex-col gap-1">
              <a href={file.path} className="font-medium font-mono text-title hover:text-primary">
                {file.path.split("/").at(-1)}
              </a>
              <span className="text-body text-muted-foreground leading-normal">{file.note}</span>
            </span>
            <CopyButton
              label={`Copy the address of ${file.path}`}
              bare
              tone="neutral"
              text={`${SITE}${file.path}`}
              className="size-9 p-0! touch:size-10 narrow:size-10"
            />
          </li>
        ))}
      </ul>
    </section>
  )
}
