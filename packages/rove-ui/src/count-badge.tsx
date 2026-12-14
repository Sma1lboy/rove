export function CountBadge({ count }: { count: number }) {
  return (
    <span
      key={count}
      className="absolute -top-1 -right-1.5 z-1 grid h-4.5 min-w-4.5 place-items-center rounded-full bg-primary px-1.5 font-sans text-[12px] leading-none font-semibold text-primary-foreground normal-nums motion-safe:animate-pop"
    >
      {count > 99 ? "99+" : count}
    </span>
  )
}
