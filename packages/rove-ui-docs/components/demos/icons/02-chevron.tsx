import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Fold } from "@sma1lboy/rove-ui/motion.tsx"
import { useState } from "react"

const FILES = ["src/refunds/round.ts", "src/refunds/round.test.ts", "CHANGELOG.md"]

export default function IconsChevron() {
  const [open, setOpen] = useState(true)
  return (
    <div className="w-full max-w-xs rounded-panel border border-border/60 bg-panel p-2.5">
      <button
        type="button"
        aria-expanded={open}
        className="flex w-full cursor-pointer items-center gap-2 rounded-item px-2.5 py-2 text-left hover:bg-accent"
        onClick={() => setOpen(!open)}
      >
        <Chevron right={!open} className="text-subtle-foreground" />3 files changed
      </button>
      <Fold open={open}>
        <ul className="m-0 flex list-none flex-col gap-1 pt-0.5 pr-2.5 pb-1.5 pl-7 font-mono text-meta text-muted-foreground">
          {FILES.map((path) => (
            <li key={path}>{path}</li>
          ))}
        </ul>
      </Fold>
    </div>
  )
}
