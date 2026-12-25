import { cn } from "../cn"

export const SKELETON =
  "block flex-none bg-foreground/8 bg-[linear-gradient(100deg,transparent_38%,color-mix(in_oklab,var(--raised)_40%,transparent)_50%,transparent_62%)] bg-fixed bg-[length:200%_100%] bg-no-repeat animate-wait-in motion-safe:[animation:var(--animate-shimmer),var(--animate-wait-in)] motion-reduce:bg-none"

const ROUND = { item: "rounded-item", pill: "rounded-control", none: "" } as const

export function Skeleton({
  circle,
  round = circle ? "pill" : "item",
  className,
}: {
  circle?: boolean
  round?: keyof typeof ROUND
  className?: string
}) {
  return <span aria-hidden="true" className={cn(SKELETON, ROUND[round], className)} />
}

export function SkeletonText({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <span aria-hidden="true" className={cn("flex w-full flex-col gap-2 py-0.5", className)}>
      {Array.from({ length: lines }, (_, i) => i).map((line) => (
        <span
          key={line}
          className={cn(SKELETON, "h-3 rounded-control", line === lines - 1 && lines > 1 ? "w-3/5" : "w-full")}
        />
      ))}
    </span>
  )
}
