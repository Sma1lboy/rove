"use client"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { CelestialPlate } from "@sma1lboy/rove-ui/celestial.tsx"
import { Chip } from "@sma1lboy/rove-ui/chip.tsx"
import { CONFIRM_INLINE } from "@sma1lboy/rove-ui/confirm-inline.tsx"
import { CountBadge } from "@sma1lboy/rove-ui/count-badge.tsx"
import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Icon, type IconName } from "@sma1lboy/rove-ui/icon.tsx"
import { Swap } from "@sma1lboy/rove-ui/motion.tsx"
import { Pending } from "@sma1lboy/rove-ui/stale.tsx"
import { ToastPill } from "@sma1lboy/rove-ui/toaster.tsx"
import { type ReactNode, useEffect, useState } from "react"

const none = () => {}
const SHOWN: readonly IconName[] = [
  "git-branch",
  "terminal",
  "file-diff",
  "message",
  "robot",
  "folder",
  "rocket",
  "bell",
]
const WORDS = ["Queued", "Running", "Merged"] as const

function Changing() {
  const [at, setAt] = useState(0)
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const timer = setInterval(() => setAt((n) => n + 1), 1800)
    return () => clearInterval(timer)
  }, [])
  const word = WORDS[at % WORDS.length] ?? WORDS[0]
  return (
    <span className="rounded-control bg-control px-4 py-2 font-medium text-body">
      <Swap on={word}>{word}</Swap>
    </span>
  )
}

export const REST_THUMBS: Record<string, ReactNode> = {
  toaster: (
    <div className="flex flex-col items-center gap-2">
      <ToastPill item={{ id: 1, tone: "success", text: "Pull request merged" }} onClose={none} />
      <ToastPill item={{ id: 2, tone: "error", text: "Push was refused" }} onClose={none} />
    </div>
  ),
  "confirm-inline": (
    <div className={`w-full max-w-60 ${CONFIRM_INLINE}`}>
      <strong className="font-semibold">Stop this session?</strong>
      <p>The branch stays.</p>
      <div className="mt-2 flex justify-end gap-2">
        <Button size="sm">Cancel</Button>
        <Button size="sm" tone="danger">
          Stop
        </Button>
      </div>
    </div>
  ),
  "error-line": <ErrorLine>A branch named main already exists.</ErrorLine>,
  stale: (
    <div className="w-44">
      <Pending rows={3} label="Loading" />
    </div>
  ),
  dots: (
    <span className="inline-flex items-center gap-2 text-body text-muted-foreground">
      Waiting for the server <Dots />
    </span>
  ),
  chip: (
    <div className="flex flex-wrap items-center justify-center gap-3">
      <Chip tone="success">passed</Chip>
      <Chip tone="warning">2 behind</Chip>
      <Chip tone="danger">failed</Chip>
      <Chip tone="info">draft</Chip>
    </div>
  ),
  "count-badge": (
    <span className="relative inline-flex">
      <Button size="lg">Inbox</Button>
      <CountBadge count={3} />
    </span>
  ),
  "swipe-row": (
    <div className="relative w-full max-w-60 overflow-hidden rounded-item bg-destructive text-body">
      <span className="absolute inset-y-0 right-4 flex items-center font-semibold text-background">Delete</span>
      <div className="relative -translate-x-18 bg-control py-3 pr-3 pl-21">Flaky upload test</div>
    </div>
  ),
  icons: (
    <div className="grid grid-cols-4 gap-x-6 gap-y-5">
      {SHOWN.map((name) => (
        <Icon key={name} name={name} size="lg" />
      ))}
    </div>
  ),
  motion: <Changing />,
  celestial: <CelestialPlate scene="rings" className="w-52" />,
  cn: (
    <code className="font-mono text-meta">
      cn(<span className="text-primary">"px-3"</span>, on && <span className="text-primary">"bg-accent"</span>)
    </code>
  ),
}
