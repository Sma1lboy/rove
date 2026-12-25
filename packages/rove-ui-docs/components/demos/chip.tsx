import { Chip } from "@sma1lboy/rove-ui/chip.tsx"

export default function ChipDemo() {
  return (
    <ul className="m-0 flex w-full max-w-xs list-none flex-col gap-0.5 rounded-panel border border-border/60 bg-panel p-2.5">
      <li className="flex items-center gap-2 rounded-item bg-accent px-2.5 py-2">
        <span className="min-w-0 flex-1 truncate">Fix the login redirect</span>
        <Chip>main</Chip>
      </li>
      <li className="flex items-center gap-2 rounded-item px-2.5 py-2">
        <span className="min-w-0 flex-1 truncate">Rounding in refunds</span>
        <Chip tone="warning">2 behind</Chip>
      </li>
      <li className="flex items-center gap-2 rounded-item px-2.5 py-2">
        <span className="min-w-0 flex-1 truncate">Faster cold start</span>
        <Chip tone="success">merged</Chip>
      </li>
    </ul>
  )
}
