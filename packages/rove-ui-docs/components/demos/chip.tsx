import { Chip } from "@sma1lboy/rove-ui/chip.tsx"

export default function ChipDemo() {
  return (
    <ul className="m-0 flex w-full max-w-xs list-none flex-col rounded-md border border-border bg-card p-1">
      <li className="flex items-center gap-2 rounded-sm bg-accent px-2 py-1.5">
        <span className="min-w-0 flex-1 truncate">Fix the login redirect</span>
        <Chip>main</Chip>
      </li>
      <li className="flex items-center gap-2 px-2 py-1.5">
        <span className="min-w-0 flex-1 truncate">Rounding in refunds</span>
        <Chip tone="warning">2 behind</Chip>
      </li>
    </ul>
  )
}
