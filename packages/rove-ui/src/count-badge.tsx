export function CountBadge({ count, onIcon }: { count: number; onIcon?: boolean }) {
  return (
    <span
      key={count}
      className={`absolute z-1 grid ${onIcon ? "-top-2 left-[calc(100%-4px)]" : "-top-1 left-[calc(100%-0.75rem)]"} h-4.5 min-w-4.5 place-items-center rounded-control bg-primary px-1.5 font-sans text-[12px] leading-none font-semibold text-primary-foreground tabular-nums motion-safe:animate-pop`}
    >
      {count > 99 ? "99+" : count}
    </span>
  )
}

export function CountPill({ count }: { count: number }) {
  return (
    <span className="grid h-5.5 min-w-5.5 flex-none place-items-center rounded-control bg-primary px-1.5 font-sans text-meta leading-none font-semibold text-primary-foreground tabular-nums">
      {count > 99 ? "99+" : count}
    </span>
  )
}
