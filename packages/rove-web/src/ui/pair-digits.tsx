import { cn } from "./cn.ts"

const DIGITS =
  "flex flex-none items-center gap-1 font-mono text-[20px] leading-none font-semibold text-foreground tabular-nums"
const DIGIT = "grid h-10 w-8 place-items-center rounded-sm border-hairline border-border bg-secondary"

export function PairDigits({ verify, label }: { verify: string; label: string }) {
  return (
    <span className={DIGITS} role="img" aria-label={`${label}: ${verify}`}>
      {[...verify].map((digit, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: six fixed positions
        <span key={i} aria-hidden="true" className={cn(DIGIT, i === 3 && "ml-2")}>
          {digit}
        </span>
      ))}
    </span>
  )
}
