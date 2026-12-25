import { cn } from "../cn"

const SIZE = { xs: "size-3", sm: "size-3.5", md: "size-4", lg: "size-5.5", xl: "size-7" } as const

export function Spinner({
  size = "md",
  label = "Loading",
  className,
}: {
  size?: keyof typeof SIZE
  label?: string
  className?: string
}) {
  return (
    <span role="status" aria-label={label} className={cn("inline-grid flex-none align-middle", SIZE[size], className)}>
      <svg
        viewBox="0 0 16 16"
        fill="none"
        aria-hidden="true"
        className="size-full motion-safe:animate-spin motion-safe:[animation-duration:700ms] motion-reduce:animate-mark-pulse [&>*]:[vector-effect:non-scaling-stroke]"
      >
        <circle cx="8" cy="8" r="6.5" stroke="currentColor" strokeOpacity="0.2" strokeWidth="1.75" />
        <path d="M14.5 8A6.5 6.5 0 0 0 8 1.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
      </svg>
    </span>
  )
}
