import { Button } from "@sma1lboy/rove-ui/button.tsx"

const TONES = [
  ["neutral", "Cancel"],
  ["primary", "Create session"],
  ["ink", "Get started"],
  ["raised", "Browse"],
  ["clear", "Skip"],
  ["dangerQuiet", "Discard"],
  ["danger", "Delete worktree"],
] as const

export default function ButtonTone() {
  return (
    <ul className="m-0 flex max-w-md list-none flex-wrap justify-center gap-y-6 p-0">
      {TONES.map(([tone, label]) => (
        <li key={tone} className="flex w-36 flex-col items-center gap-2">
          <span className={`rounded-control p-2 ${tone === "raised" ? "bg-canvas" : ""}`}>
            <Button tone={tone}>{label}</Button>
          </span>
          <span className="font-mono text-meta text-subtle-foreground">{tone}</span>
        </li>
      ))}
    </ul>
  )
}
