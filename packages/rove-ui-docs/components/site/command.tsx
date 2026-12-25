"use client"
import { CopyButton } from "@/components/site/copy-button"
import { RUNNERS, useRunner } from "@/lib/runners"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"

export function Command({ run, className = "my-4" }: { run: string; className?: string }) {
  const { name, pick, run: runner } = useRunner()
  const rest = `shadcn@latest ${run}`
  return (
    <div className={`dark not-prose rounded-panel bg-panel p-2 text-foreground ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <Segmented label="Package manager" value={name} picks={RUNNERS} onPick={pick} />
        <CopyButton
          label="Copy"
          bare
          tone="neutral"
          text={`${runner} ${rest}`}
          className="size-8 p-0! touch:size-10 narrow:size-10"
        />
      </div>
      <pre className="fade-end overflow-x-auto pr-4 pl-3 pt-4 pb-3 font-mono text-body leading-relaxed scrollbar-none">
        <code>
          <span className="text-primary">{runner}</span> {rest}
        </code>
      </pre>
    </div>
  )
}

export function CommandPill({ run }: { run: string }) {
  const { run: runner } = useRunner()
  const text = `${runner} shadcn@latest ${run}`
  return (
    <div className="dark flex min-h-10 max-w-full items-center rounded-control bg-panel py-1 pr-1 pl-5 text-foreground">
      <code className="fade-end min-w-0 overflow-x-auto pr-4 whitespace-nowrap font-mono text-body scrollbar-none">
        <span className="text-primary">{runner}</span> shadcn@latest {run}
      </code>
      <CopyButton
        label="Copy the command"
        bare
        tone="neutral"
        text={text}
        className="size-8 p-0! touch:size-10 narrow:size-10"
      />
    </div>
  )
}
