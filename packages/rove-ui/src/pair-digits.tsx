import { cn } from "./cn"

const DIGITS =
  "flex flex-none items-center gap-1.5 font-mono text-[20px] leading-none font-medium text-foreground tabular-nums"
const DIGIT = "grid h-11 w-9 place-items-center rounded-item bg-secondary"

export function PairDigits({ verify, label }: { verify: string; label: string }) {
  return (
    <span className={DIGITS} role="img" aria-label={`${label}: ${verify}`}>
      {[...verify].map((digit, i) => (
        <span key={`${i}:${digit}`} aria-hidden="true" className={cn(DIGIT, i === 3 && "ml-2.5")}>
          {digit}
        </span>
      ))}
    </span>
  )
}
