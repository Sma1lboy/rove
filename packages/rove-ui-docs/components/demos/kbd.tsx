import { Keys } from "@sma1lboy/rove-ui/display/kbd.tsx"

const ROWS = [
  { name: "Jump to a session", combo: "mod+k" },
  { name: "New session", combo: "mod+shift+n" },
  { name: "Go to the inbox", combo: "g i" },
  { name: "Send", combo: "enter" },
] as const

export default function KbdDemo() {
  return (
    <ul className="m-0 flex w-full max-w-xs list-none flex-col p-0">
      {ROWS.map((row) => (
        <li
          key={row.name}
          className="flex min-h-8 items-center justify-between gap-3 rounded-item px-2.5 hover:bg-accent"
        >
          <span className="min-w-0 truncate">{row.name}</span>
          <Keys combo={row.combo} />
        </li>
      ))}
    </ul>
  )
}
