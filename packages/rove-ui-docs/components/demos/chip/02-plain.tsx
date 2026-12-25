import { Chip } from "@sma1lboy/rove-ui/chip.tsx"

const FILES = [
  ["src/refunds/round.ts", 42, 7],
  ["src/refunds/round.test.ts", 118, 0],
] as const

export default function ChipPlain() {
  return (
    <ul className="m-0 flex w-full max-w-xs list-none flex-col rounded-panel border border-border/60 bg-panel p-2.5">
      {FILES.map(([path, added, removed]) => (
        <li key={path} className="flex items-center gap-2 px-2.5 py-1.5">
          <span className="min-w-0 flex-1 truncate font-mono text-meta">{path}</span>
          <Chip plain tone="success">
            +{added}
          </Chip>
          {removed > 0 && (
            <Chip plain tone="danger">
              −{removed}
            </Chip>
          )}
        </li>
      ))}
    </ul>
  )
}
