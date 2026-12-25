import { useEffect, useState } from "react"
import { Button } from "../button"
import { Chip } from "../chip"
import { Accordion } from "../display/accordion"
import { Alert } from "../display/alert"
import { Avatar, AvatarGroup, type Person } from "../display/avatar"
import { Badge } from "../display/badge"
import { Breadcrumb } from "../display/breadcrumb"
import { Card, CardFooter, CardTitle } from "../display/card"
import { type Column, DataTable } from "../display/data-table"
import { EmptyState } from "../display/empty-state"
import { HoverCard } from "../display/hover-card"
import { Keys } from "../display/kbd"
import { Pagination } from "../display/pagination"
import { Progress } from "../display/progress"
import { ScrollArea } from "../display/scroll-area"
import { Sidebar, type SidebarGroup } from "../display/sidebar"
import { Spinner } from "../display/spinner"
import { Sparkline, Stat } from "../display/stat"
import { Stepper } from "../display/stepper"
import { Timeline, TimelineItem } from "../display/timeline"
import { Icon } from "../icon"
import { iconButton } from "../recipes"
import { Sheet } from "../sheet"
import { Tabs } from "../tabs"

interface Session {
  readonly id: string
  readonly title: string
  readonly branch: string
  readonly owner: Person
  readonly state: "Running" | "Needs you" | "Done" | "Failed"
  readonly cost: number
  readonly minutes: number
}

const PEOPLE = {
  ada: { name: "Ada Lovelace", tone: "primary", status: "online" },
  lin: { name: "Lin Chen", tone: "info", status: "away" },
  sam: { name: "Sam Ortiz", tone: "success" },
  wang: { name: "王小明", tone: "warning", status: "busy" },
} as const satisfies Record<string, Person>

const SESSIONS: readonly Session[] = [
  {
    id: "s1",
    title: "Faster cold start",
    branch: "perf/cold-start",
    owner: PEOPLE.ada,
    state: "Running",
    cost: 1.82,
    minutes: 2,
  },
  {
    id: "s2",
    title: "Fix the login redirect",
    branch: "fix/login-redirect",
    owner: PEOPLE.lin,
    state: "Needs you",
    cost: 0.47,
    minutes: 14,
  },
  {
    id: "s3",
    title: "Rounding in refunds",
    branch: "feat/refund-rounding",
    owner: PEOPLE.sam,
    state: "Done",
    cost: 3.05,
    minutes: 62,
  },
  {
    id: "s4",
    title: "把设置页搬到新的卡片布局",
    branch: "ui/settings-cards",
    owner: PEOPLE.wang,
    state: "Done",
    cost: 0.91,
    minutes: 190,
  },
  {
    id: "s5",
    title: "Upgrade the test runner",
    branch: "chore/vitest-4",
    owner: PEOPLE.ada,
    state: "Failed",
    cost: 2.4,
    minutes: 240,
  },
  {
    id: "s6",
    title: "Keyboard help page",
    branch: "docs/keybindings",
    owner: PEOPLE.sam,
    state: "Done",
    cost: 0.33,
    minutes: 400,
  },
  {
    id: "s7",
    title: "Phone sheet drag",
    branch: "fix/sheet-drag",
    owner: PEOPLE.lin,
    state: "Running",
    cost: 1.1,
    minutes: 5,
  },
]
const STATE_TONE = { Running: "success", "Needs you": "warning", Done: "muted", Failed: "danger" } as const
const PER_PAGE = 5

const NAV: readonly SidebarGroup[] = [
  {
    items: [
      { id: "overview", label: "Overview", icon: "gauge" },
      { id: "inbox", label: "Inbox", icon: "inbox", count: 3 },
      { id: "sessions", label: "Sessions", icon: "message", count: SESSIONS.length },
    ],
  },
  {
    title: "Workspaces",
    items: [
      {
        id: "rove",
        label: "rove",
        icon: "folder",
        children: [
          { id: "rove-main", label: "main" },
          { id: "rove-cold", label: "perf/cold-start", count: 2 },
        ],
      },
      { id: "codefox", label: "codefox", icon: "folder" },
    ],
  },
  { title: "Set up", items: [{ id: "settings", label: "Settings", icon: "settings" }] },
]

const ago = (minutes: number): string => (minutes < 60 ? `${minutes}m` : `${Math.round(minutes / 60)}h`)

const COLUMNS: readonly Column<Session>[] = [
  {
    id: "title",
    header: "Session",
    sort: (a, b) => a.title.localeCompare(b.title),
    cell: (row) => (
      <span className="grid max-w-44 min-w-0">
        <span className="truncate font-medium" data-tip={row.title} data-tip-cut="">
          {row.title}
        </span>
        <span className="truncate font-mono text-meta text-subtle-foreground" data-tip={row.branch} data-tip-cut="">
          {row.branch}
        </span>
      </span>
    ),
  },
  {
    id: "owner",
    header: "Owner",
    sort: (a, b) => a.owner.name.localeCompare(b.owner.name),
    cell: (row) => (
      <span className="inline-flex items-center gap-2 whitespace-nowrap">
        <Avatar {...row.owner} size="xs" />
        <span className="hidden @lg/table:inline w-narrow:inline">
          <HoverCard
            card={
              <span className="flex items-center gap-2">
                <Avatar {...row.owner} size="lg" />
                <span className="flex min-w-0 flex-col">
                  <span className="truncate font-semibold">{row.owner.name}</span>
                  <span className="text-meta text-muted-foreground">
                    {SESSIONS.filter((s) => s.owner === row.owner).length} sessions this week
                  </span>
                </span>
              </span>
            }
          >
            {row.owner.name}
          </HoverCard>
        </span>
      </span>
    ),
  },
  {
    id: "state",
    header: "State",
    cell: (row) => (
      <Badge tone={STATE_TONE[row.state]} size="sm" dot={row.state !== "Running"} live={row.state === "Running"}>
        {row.state}
      </Badge>
    ),
  },
  {
    id: "cost",
    header: "Cost",
    className: "hidden @lg/table:table-cell",
    end: true,
    sort: (a, b) => a.cost - b.cost,
    cell: (row) => `$${row.cost.toFixed(2)}`,
  },
  { id: "when", header: "Active", end: true, sort: (a, b) => a.minutes - b.minutes, cell: (row) => ago(row.minutes) },
]

const FILTERS = [
  { id: "all", label: "All" },
  { id: "open", label: "Open" },
  { id: "failed", label: "Failed" },
  { id: "archived", label: "Archived" },
] as const
type Filter = (typeof FILTERS)[number]["id"]

const shownFor = (filter: Filter): readonly Session[] =>
  filter === "all"
    ? SESSIONS
    : filter === "open"
      ? SESSIONS.filter((s) => s.state === "Running" || s.state === "Needs you")
      : filter === "failed"
        ? SESSIONS.filter((s) => s.state === "Failed")
        : []

export function Dashboard({ className }: { className?: string }) {
  const [page, setPage] = useState("overview")
  const [collapsed, setCollapsed] = useState(false)
  const [filter, setFilter] = useState<Filter>("all")
  const [at, setAt] = useState(1)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [tick, setTick] = useState(0)
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    if (!loading) return
    const timer = window.setTimeout(() => {
      setLoading(false)
      setTick((n) => n + 1)
    }, 900)
    return () => window.clearTimeout(timer)
  }, [loading])
  const [nav, setNav] = useState(false)
  const rows = shownFor(filter)
  const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE))
  const current = Math.min(at, pages)
  const merged = 128 + tick * 7
  const spend = 42.18 + tick * 3.4
  const used = Math.min(100, 46 + tick * 9)
  return (
    <div
      className={`flex min-h-0 w-full min-w-0 overflow-hidden bg-canvas font-sans text-body text-foreground ${className ?? ""}`}
    >
      <Sidebar
        label="Main"
        className="w-narrow:hidden"
        groups={NAV}
        value={page}
        onSelect={setPage}
        collapsed={collapsed}
        onCollapse={setCollapsed}
        header={<span className="truncate font-semibold">Rove</span>}
        footer={
          <>
            <Avatar {...PEOPLE.ada} size="sm" className="mx-1" />
            <span className="min-w-0 truncate text-meta text-muted-foreground">ada@rove.run</span>
          </>
        }
      />
      {nav && (
        <Sheet label="Navigation" onClose={() => setNav(false)}>
          {(close) => (
            <Sidebar
              label="Main"
              fill
              groups={NAV}
              value={page}
              onSelect={(id) => {
                setPage(id)
                close()
              }}
              header={<span className="truncate font-semibold">Rove</span>}
            />
          )}
        </Sheet>
      )}
      <main className="@container flex min-w-0 flex-1 flex-col gap-3 overflow-y-auto p-3 pl-1 w-narrow:pl-3">
        <header className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 px-1">
          <span className="flex min-w-0 items-center gap-1">
            <button
              type="button"
              aria-label="Open the navigation"
              data-opens=""
              className={`${iconButton({ small: true })} hidden! focus-visible:outline-1 focus-visible:outline-ring w-narrow:grid!`}
              onClick={() => setNav(true)}
            >
              <Icon name="layout-sidebar" size="md" />
            </button>
            <Breadcrumb items={[{ label: "rove", onSelect: () => setPage("rove-main") }, { label: "Overview" }]} />
          </span>
          <span className="flex items-center gap-2">
            <AvatarGroup label="People in this workspace" people={Object.values(PEOPLE)} size="sm" max={3} />
            <Button tone="raised" className="whitespace-nowrap" disabled={loading} onClick={() => setLoading(true)}>
              {loading ? <Spinner size="sm" label="Refreshing" /> : <Icon name="refresh" />}
              Refresh
            </Button>
            <Button tone="primary" className="whitespace-nowrap">
              New session
              <Keys combo="mod+n" tone="ghost" className="touch:hidden w-narrow:hidden" />
            </Button>
          </span>
        </header>
        <Alert tone="warning" title="fix/login-redirect is 12 commits behind main" onDismiss={() => {}}>
          Rebase it before you merge, or the checks run against old code.
        </Alert>
        <div className="grid grid-cols-1 gap-3 @md:grid-cols-2 @3xl:grid-cols-4">
          <Card>
            <Stat
              label="Merged this week"
              icon={<Icon name="git-merge" />}
              value={merged}
              delta={12}
              hint="vs last week"
            >
              <Sparkline label="Merged per day" points={[4, 6, 5, 9, 8, 12, 14 + tick]} />
            </Stat>
          </Card>
          <Card>
            <Stat
              label="Spend"
              icon={<Icon name="bolt" />}
              value={`$${spend.toFixed(2)}`}
              delta={-8}
              good="down"
              hint="vs last week"
            >
              <Sparkline label="Spend per day" tone="success" points={[9, 8, 9, 7, 6, 7, 5 + tick]} />
            </Stat>
          </Card>
          <Card>
            <Stat label="Median review" icon={<Icon name="clock" />} value="3.2" unit="h" delta={0} hint="no change">
              <Sparkline label="Review time per day" tone="ink" points={[3.6, 3.1, 3.4, 2.9, 3.3, 3, 3.2]} />
            </Stat>
          </Card>
          <Card>
            <Stat label="Context used" icon={<Icon name="cpu" />} value={used} unit="%" hint="of 200k tokens">
              <div className="mt-auto flex h-8 items-end pb-1">
                <Progress label="Context used" value={used} tone={used > 80 ? "warning" : "primary"} />
              </div>
            </Stat>
          </Card>
        </div>
        <div className="grid grid-cols-1 gap-3 @3xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-3">
            <Card pad="sm">
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 px-1 pt-1">
                <CardTitle title="Sessions" note={`${selected.size} selected`} />
                <Tabs
                  label="Filter sessions"
                  boxed
                  tabs={FILTERS}
                  value={filter}
                  onChange={(next) => {
                    setFilter(next)
                    setAt(1)
                  }}
                />
              </div>
              <div className="@container/table min-w-0">
                <DataTable
                  label="Sessions"
                  columns={COLUMNS}
                  rows={rows.slice((current - 1) * PER_PAGE, current * PER_PAGE)}
                  rowId={(row) => row.id}
                  selectLabel={(row) => `Select ${row.title}`}
                  selected={selected}
                  onSelect={setSelected}
                  loading={loading}
                  empty={
                    <EmptyState icon={<Icon name="archive" />} title="Nothing archived">
                      Sessions you archive stay here for 30 days.
                    </EmptyState>
                  }
                />
              </div>
              <CardFooter>
                <span className="pl-1 tabular-nums">
                  {rows.length} {rows.length === 1 ? "session" : "sessions"}
                </span>
                <Pagination label="Session pages" page={current} pages={pages} onPage={setAt} />
              </CardFooter>
            </Card>
            <div className="grid flex-1 grid-cols-1 gap-3 @lg:grid-cols-2">
              <Card pad="sm">
                <Accordion
                  items={[
                    {
                      id: "files",
                      title: "Where does a session keep its files?",
                      content: "In its own git worktree, next to your repo.",
                    },
                    {
                      id: "cloud",
                      title: "Does my code leave this computer?",
                      content: "No. Rove runs on your machine.",
                    },
                  ]}
                />
              </Card>
              <Card>
                <CardTitle title="Storage" note="Worktrees of merged sessions can go." />
                <Progress label="Disk used by worktrees" value={62} caption hint="31 of 50 GB" tone="ink" />
              </Card>
            </div>
          </div>
          <div className="flex min-w-0 flex-col gap-3">
            <Card>
              <CardTitle title="Activity">
                <Chip>today</Chip>
              </CardTitle>
              <ScrollArea label="Activity" fade={false} className="-mx-1" contentClassName="px-1">
                <Timeline>
                  <TimelineItem tone="success" live title="Running the tests" time="now">
                    184 of 240 passed so far.
                  </TimelineItem>
                  <TimelineItem tone="primary" icon={<Icon name="git-pull-request" />} title="Opened #4127" time="2m" />
                  <TimelineItem tone="danger" icon={<Icon name="flame" />} title="unit-gate failed" time="14m">
                    Type error in src/main.tsx.
                  </TimelineItem>
                  <TimelineItem icon={<Icon name="file-diff" />} title="Changed 3 files" time="20m" />
                  <TimelineItem title="Started from main" time="1h" />
                </Timeline>
              </ScrollArea>
            </Card>
            <Card className="flex-1">
              <CardTitle title="Release 0.42" note="Publishing waits for a one-time code." />
              <Stepper
                label="Release"
                layout="down"
                current={2}
                steps={[
                  { label: "Checks", note: "240 passed" },
                  { label: "Build" },
                  { label: "Publish" },
                  { label: "Tag" },
                ]}
              />
            </Card>
          </div>
        </div>
      </main>
    </div>
  )
}
