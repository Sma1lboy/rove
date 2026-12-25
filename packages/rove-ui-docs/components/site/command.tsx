"use client"
import { CopyButton } from "@/components/site/copy-button"
import { RUNNERS, useRunner } from "@/lib/runners"
import { useLang } from "@/lib/use-lang"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"

export function Command({ run, className = "my-4" }: { run: string; className?: string }) {
  const { name, pick, run: runner } = useRunner()
  const rest = `shadcn@latest ${run}`
  const { t } = useLang()
  return (
    <div className={`dark not-prose rounded-panel bg-panel p-2 text-foreground ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <Segmented label={t.packageManager} value={name} picks={RUNNERS} onPick={pick} />
        <CopyButton label={t.copy} bare tone="neutral" text={`${runner} ${rest}`} />
      </div>
      <pre className="fade-end overflow-x-auto pr-4 pl-3 pt-4 pb-3 font-mono text-body leading-relaxed scrollbar-none max-sm:whitespace-pre-wrap max-sm:[mask-image:none]">
        <code>
          <span className="text-primary">{runner}</span> {rest}
        </code>
      </pre>
    </div>
  )
}

export function CommandPill({ run, raised }: { run: string; raised?: boolean }) {
  const { run: runner } = useRunner()
  const text = `${runner} shadcn@latest ${run}`
  const { t } = useLang()
  return (
    <div
      className={`dark flex min-h-10 max-w-full items-center rounded-full [--radius-control:999px] [--radius-icon:999px] py-1 pr-1 pl-5 text-foreground max-sm:pl-3 ${raised ? "bg-control" : "bg-panel"}`}
    >
      <code className="fade-end min-w-0 overflow-x-auto pr-4 whitespace-nowrap font-mono text-body scrollbar-none max-sm:pr-1 max-sm:text-meta max-sm:tracking-tighter max-sm:[mask-image:linear-gradient(to_left,transparent,black_0.25rem)]">
        <span className="text-primary">{runner}</span> shadcn@latest {run}
      </code>
      <CopyButton label={t.copyCommand} bare tone="neutral" text={text} />
    </div>
  )
}
