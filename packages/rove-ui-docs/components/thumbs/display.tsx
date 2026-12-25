"use client"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Chip } from "@sma1lboy/rove-ui/chip.tsx"
import { FOLD_TRIGGER } from "@sma1lboy/rove-ui/display/accordion.tsx"
import { Badge } from "@sma1lboy/rove-ui/display/badge.tsx"
import { Card, CardFooter, CardTitle } from "@sma1lboy/rove-ui/display/card.tsx"
import { EmptyState } from "@sma1lboy/rove-ui/display/empty-state.tsx"
import { Pagination } from "@sma1lboy/rove-ui/display/pagination.tsx"
import { Sidebar } from "@sma1lboy/rove-ui/display/sidebar.tsx"
import { Skeleton } from "@sma1lboy/rove-ui/display/skeleton.tsx"
import { Sparkline, Stat } from "@sma1lboy/rove-ui/display/stat.tsx"
import { Stepper } from "@sma1lboy/rove-ui/display/stepper.tsx"
import { Table, TableCell, TableHeader, TableRow } from "@sma1lboy/rove-ui/display/table.tsx"
import { Timeline, TimelineItem } from "@sma1lboy/rove-ui/display/timeline.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import type { ReactNode } from "react"

const none = () => {}
const PLATE = "w-full rounded-overlay bg-canvas p-2.5"

function StillTable({ ticks }: { ticks?: boolean }) {
  return (
    <Table label="Branches" className="w-56">
      <thead>
        <tr>
          <TableHeader>Branch</TableHeader>
          <TableHeader end>{ticks ? "Cost ↑" : "Files"}</TableHeader>
        </tr>
      </thead>
      <tbody>
        {(
          [
            ["cold-start", "3"],
            ["login-redirect", "11"],
          ] as const
        ).map(([name, files], i) => (
          <TableRow key={name} selected={ticks && i === 0}>
            <TableCell className="font-mono text-meta">{name}</TableCell>
            <TableCell end>{ticks ? `$${files}.20` : files}</TableCell>
          </TableRow>
        ))}
      </tbody>
    </Table>
  )
}

const NAV = [
  {
    items: [
      { id: "inbox", label: "Inbox", icon: "inbox", count: 3 },
      { id: "sessions", label: "Sessions", icon: "message" },
      { id: "kanban", label: "Kanban", icon: "layout-kanban" },
    ],
  },
] as const

export const DISPLAY_THUMBS: Record<string, ReactNode> = {
  card: (
    <div className={PLATE}>
      <Card pad="sm">
        <CardTitle title="Faster cold start" note="3 files changed" />
        <CardFooter>
          <span>2m ago</span>
          <Badge tone="success" size="sm" dot>
            Running
          </Badge>
        </CardFooter>
      </Card>
    </div>
  ),
  stat: (
    <div className="w-44">
      <Stat label="Merged this week" value={128} delta={12}>
        <Sparkline label="Merged per day" points={[4, 6, 5, 9, 8, 12, 14]} />
      </Stat>
    </div>
  ),
  timeline: (
    <div className="w-52">
      <Timeline>
        <TimelineItem tone="success" title="Running the tests" time="now" />
        <TimelineItem tone="primary" icon={<Icon name="git-pull-request" />} title="Opened #4127" time="2m" />
        <TimelineItem title="Started from main" time="14m" />
      </Timeline>
    </div>
  ),
  stepper: (
    <div className="w-56">
      <Stepper
        label="New session"
        layout="across"
        current={1}
        steps={[{ label: "Repo" }, { label: "Engine" }, { label: "Start" }]}
      />
    </div>
  ),
  table: <StillTable />,
  "data-table": <StillTable ticks />,
  sidebar: (
    <div className="flex h-full items-end">
      <Sidebar
        label="Main"
        className="w-48! rounded-t-overlay bg-canvas"
        groups={NAV}
        value="sessions"
        onSelect={none}
      />
    </div>
  ),
  dashboard: (
    <div className="flex h-full w-full gap-1.5 self-end rounded-t-overlay bg-canvas p-1.5 pb-0">
      <div className="flex w-10 flex-col gap-1.5 pt-1">
        <Skeleton className="h-2 w-full rounded-control motion-safe:animate-none" />
        <Skeleton className="h-2 w-3/4 rounded-control motion-safe:animate-none" />
        <Skeleton className="h-2 w-full rounded-control motion-safe:animate-none" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="grid grid-cols-2 gap-1.5">
          <div className="rounded-item bg-panel p-2">
            <Stat label="Merged" value={128} />
          </div>
          <div className="rounded-item bg-panel p-2">
            <Stat label="Spend" value="$42" />
          </div>
        </div>
        <div className="flex-1 rounded-t-item bg-panel" />
      </div>
    </div>
  ),
  accordion: (
    <div className="flex w-56 flex-col gap-0.5">
      <span className={`${FOLD_TRIGGER} bg-accent`}>
        <span className="min-w-0 flex-1 truncate">Where are the files?</span>
        <Chevron className="text-foreground" />
      </span>
      <span className="px-2.5 pb-2 text-muted-foreground">In its own git worktree.</span>
      <span className={FOLD_TRIGGER}>
        <span className="min-w-0 flex-1 truncate">Which engines?</span>
        <Chevron right className="text-subtle-foreground" />
      </span>
    </div>
  ),
  "scroll-area": (
    <div className="relative h-28 w-44 overflow-hidden rounded-overlay bg-canvas p-2 [mask-image:linear-gradient(to_bottom,#000_70%,transparent)]">
      <ul className="m-0 flex list-none flex-col gap-0.5 p-0 font-mono text-meta">
        {["v1.4.40", "v1.4.39", "v1.4.38", "v1.4.37"].map((tag, i) => (
          <li key={tag} className={`rounded-item px-2.5 py-1.5 ${i === 1 ? "bg-accent" : ""}`}>
            {tag}
          </li>
        ))}
      </ul>
      <span className="absolute top-3 right-1 h-10 w-1.5 rounded-control bg-border-strong/45" />
    </div>
  ),
  "empty-state": (
    <EmptyState size="md" className="py-2!" icon={<Icon name="inbox" />} title="Nothing needs you">
      Finished sessions show up here.
    </EmptyState>
  ),
  pagination: <Pagination page={2} pages={9} onPage={none} around={0} />,
  "context-menu": (
    <div className="flex w-52 flex-col rounded-overlay border-hairline border-border/60 bg-popover p-1.5 shadow-popover">
      <span className="flex min-h-8 items-center rounded-item bg-accent px-2.5 font-medium">Open</span>
      <span className="flex min-h-8 items-center rounded-item px-2.5 font-medium">Rename</span>
      <span className="flex min-h-8 items-center justify-between rounded-item px-2.5 font-medium">
        Move to <Chevron right className="text-subtle-foreground" />
      </span>
    </div>
  ),
  "hover-card": (
    <div className="flex flex-col items-start gap-2">
      <span className="font-medium underline decoration-foreground underline-offset-[0.2em]">perf/cold-start</span>
      <div className="flex w-48 flex-col gap-1 rounded-overlay border-hairline border-border/60 bg-popover p-3 shadow-popover">
        <span className="flex items-center justify-between gap-2 font-semibold">
          cold-start <Chip tone="warning">2 behind</Chip>
        </span>
        <span className="text-meta text-muted-foreground">240 checks passed</span>
      </div>
    </div>
  ),
}
