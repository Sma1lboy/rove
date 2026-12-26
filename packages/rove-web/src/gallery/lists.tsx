import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { PickerMenu, type PickerRow, QueueRows, QueueTray } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { type Option, OptionRow } from "@sma1lboy/rove-ui/option-list.tsx"
import { PhoneGroup, PhoneListRow } from "@sma1lboy/rove-ui/phone.tsx"
import { SETTINGS_GROUP_LABEL } from "@sma1lboy/rove-ui/settings-recipes.ts"
import { Group, IntRow, ReadOnlyRow, Row, Toggle } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { SheetRow } from "@sma1lboy/rove-ui/sheet.tsx"
import { SwipeRow } from "@sma1lboy/rove-ui/swipe-row.tsx"
import { useState } from "react"
import type { RowStatus, TaskRow } from "rove-bridge/protocol"
import { LaunchRailRow } from "../ui/chat/launch-row.tsx"
import { SessionPill } from "../ui/chat/session-pill.tsx"
import { Chip } from "../ui/controls/chip.tsx"
import { Choice, TextRow } from "../ui/controls/settings-rows.tsx"
import { MC_GROUP } from "../ui/pages/machines.ts"
import { Example, ExampleBoard, ExampleLine, PickGroup, PickRow, SampleChat, Showcase } from "../ui/pages/showcase.tsx"
import { RailNavRow } from "../ui/rail/rail-nav.tsx"
import { projectHead } from "../ui/rail/rail.ts"
import { CHIPS, ROW_TITLE_RAIL, rowClass } from "../ui/rail/row.ts"
import { Page, PageEmpty } from "../ui/shell/page-frame.tsx"
import { PG_GROW, PG_LIST, PG_ROW_LINE, PG_ROW_SUB, PG_ROW_WHEN, pgRowClass, pgRowNameClass } from "../ui/shell/page.ts"
import { ProjectPick } from "../ui/shell/project-pick.tsx"
import { SEARCH_HEAD } from "../ui/shell/search.ts"
import { StatusDots } from "../ui/status/status-dots.tsx"
import { Tile } from "./tile.tsx"

const SHOWN = {
  chat: {
    title: "Daily Brief",
    note: "Catch up across sessions.",
    example: () => <SampleChat ask="What needs my attention?" by="Daily Brief" answer="PR #228 failed a check." />,
  },
  lines: {
    title: "GitHub",
    note: "Open pull requests from a session.",
    example: () => (
      <>
        <ExampleLine icon="git-branch" title="fix/coupon-limit" note="storefront · main" />
        <ExampleLine icon="git-pull-request" title="#228 Clamp coupons" state="Open" tone="success" />
      </>
    ),
  },
} as const
type Shown = keyof typeof SHOWN

function ShowcaseTile() {
  const [at, setAt] = useState<Shown>("chat")
  return (
    <Tile name="Showcase · PickRow · Example · CardFold · ExampleBoard" from="ui/pages/showcase.tsx" wide>
      <div className="w-full">
        <Showcase
          shown={at}
          picker={
            <PickGroup label="Choose one">
              {(Object.keys(SHOWN) as Shown[]).map((id) => (
                <PickRow
                  key={id}
                  id={id}
                  mark={<Icon name={id === "chat" ? "robot" : "brand-github"} size="lg" />}
                  title={SHOWN[id].title}
                  note={SHOWN[id].note}
                  state={id === "lines" ? { text: "@octo" } : undefined}
                  on={id === at}
                  onPick={() => setAt(id)}
                />
              ))}
            </PickGroup>
          }
        >
          <Example label={SHOWN[at].title} note="Example">
            {SHOWN[at].example()}
          </Example>
          <ExampleBoard
            name="Board"
            note="Example"
            hint="Select a card to see what happens next."
            cards={[
              {
                lane: "To do",
                title: "Stale prices",
                ref: "#231",
                state: "Dispatch",
                next: "A session starts on #231.",
              },
              {
                lane: "Done",
                title: "Refund flow",
                ref: "#226",
                state: "Passed",
                tone: "success",
                next: "Review the PR.",
              },
            ]}
          />
        </Showcase>
      </div>
    </Tile>
  )
}

const st = (kind: RowStatus["kind"], reason?: RowStatus["reason"]): RowStatus => ({
  kind,
  since: 0,
  ...(reason ? { reason } : {}),
})
const SESSIONS: readonly { id: string; title: string; status: RowStatus; added?: number; removed?: number }[] = [
  { id: "s1", title: "Fix the flaky login test", status: st("running"), added: 42, removed: 7 },
  { id: "s2", title: "Add a dark mode toggle", status: st("needs-input") },
  { id: "s3", title: "Upgrade to React 19", status: st("unseen") },
  { id: "s4", title: "Move CI to Bun", status: st("attention", "error") },
  { id: "s5", title: "Write the release notes", status: st("idle") },
]
const NAV = [
  { id: "bots", label: "Bots", icon: "robot" },
  { id: "routines", label: "Routines", icon: "clock" },
  { id: "kanban", label: "Kanban", icon: "layout-kanban" },
] as const
const ENGINES: readonly Option[] = [
  { id: "claude", label: "Claude Code", detail: "Opus 5.5" },
  { id: "codex", label: "Codex" },
  { id: "copilot", label: "Copilot", note: "sign in" },
  { id: "kimi", label: "Kimi", disabled: true, dim: true },
]
const PICKER: readonly PickerRow[] = [
  { key: "a", head: "Sessions", name: "Fix the flaky login test", note: "running", session: true },
  { key: "b", name: "Add login with a passkey", note: "done", session: true },
  { key: "c", head: "Files", name: "login.spec.ts", note: "test/e2e", session: false },
  { key: "d", name: "refund.ts", note: "src/webhooks", session: false },
]
const ISSUES = [
  { n: 214, title: "Refund webhook retries forever on 410", sub: "ana, bug, p1", age: "2d" },
  { n: 212, title: "Paginate the invoices list", sub: "ben, enhancement", age: "5h" },
  { n: 209, title: "Docs: explain idempotency keys", sub: "docs", age: "9d" },
]
const TASK = { id: "s1", label: "Fix the flaky login test", repo: "/work/payments-api" } as TaskRow
const PICKS = ["stable", "next", "nightly"].map((label) => ({ value: label, label }))

function Sidebar() {
  const [at, setAt] = useState("s1")
  const [nav, setNav] = useState("bots")
  const [launch, setLaunch] = useState("l1")
  const [opened, setOpened] = useState("")
  return (
    <>
      <Tile name="rowClass (session rows)" from="ui/rail/row.ts, ui/status/status-dots.tsx">
        <div className="flex w-full flex-col">
          <div className={projectHead({ moving: false, dragging: false, grab: false })}>payments-api</div>
          {SESSIONS.map((row) => (
            <Button
              key={row.id}
              variant="row"
              className={rowClass({ selected: at === row.id, size: "rail" })}
              onClick={() => setAt(row.id)}
            >
              <StatusDots status={row.status} />
              <span className={ROW_TITLE_RAIL}>{row.title}</span>
              {row.added !== undefined && (
                <span className={CHIPS}>
                  <Chip tone="added">+{row.added}</Chip>
                  <Chip tone="removed">−{row.removed}</Chip>
                </span>
              )}
            </Button>
          ))}
        </div>
      </Tile>
      <Tile name="RailNavRow · LaunchRailRow" from="ui/rail/rail-nav.tsx, ui/chat/launch-row.tsx">
        <div className="flex w-full flex-col">
          {NAV.map((row) => (
            <RailNavRow key={row.id} icon={row.icon} active={nav === row.id} onSelect={() => setNav(row.id)}>
              {row.label}
            </RailNavRow>
          ))}
          <RailNavRow plus onSelect={() => setNav("new")}>
            New session
          </RailNavRow>
          {[
            { id: "l1", title: "Review checkout", running: true },
            { id: "l2", title: "Bump pinned deps", running: false },
          ].map((row) => (
            <LaunchRailRow
              key={row.id}
              id={row.id}
              title={row.title}
              selected={launch === row.id}
              running={row.running}
              icon
              state={<StatusDots status={st(row.running ? "running" : "idle")} />}
              status={<span className="text-meta text-subtle">{row.running ? "starting" : "queued"}</span>}
              onClick={() => setLaunch(row.id)}
            />
          ))}
        </div>
      </Tile>
      <Tile name="SessionPill" from="ui/chat/session-pill.tsx">
        <SessionPill task={TASK} onOpen={setOpened} />
        <SessionPill task={TASK} onOpen={setOpened} current />
        <span className="text-body">
          handed to <SessionPill task={TASK} onOpen={setOpened} variant="mention" />
        </span>
        <span className="font-mono text-meta text-subtle">{opened && `opened: ${opened}`}</span>
      </Tile>
    </>
  )
}

function Menus() {
  const [engine, setEngine] = useState("claude")
  const [many, setMany] = useState<readonly string[]>(["claude"])
  const [cursor, setCursor] = useState(0)
  const [pickAt, setPickAt] = useState(0)
  const [picked, setPicked] = useState("")
  const [queue, setQueue] = useState([
    { id: "q1", text: "Then open a PR and link the trace." },
    { id: "q2", text: "Run the e2e suite once more.", pending: true },
    { id: "q3", text: "Summarise what changed for the changelog." },
  ])
  return (
    <>
      <Tile name="OptionRow" from="packages/rove-ui/src/option-list.tsx">
        <div className="flex w-full gap-4">
          <div className="flex min-w-0 flex-1 flex-col" role="menu">
            {ENGINES.map((option, i) => (
              <OptionRow
                key={option.id}
                option={option}
                checked={engine === option.id}
                multi={false}
                cursor={cursor === i}
                digit={i + 1}
                onHover={() => setCursor(i)}
                onPick={() => setEngine(option.id)}
              />
            ))}
          </div>
          <div className="flex min-w-0 flex-1 flex-col" role="menu">
            {ENGINES.map((option, i) => (
              <OptionRow
                key={option.id}
                option={option}
                checked={many.includes(option.id)}
                multi
                cursor={cursor === i + 10}
                onHover={() => setCursor(i + 10)}
                onPick={() =>
                  setMany(many.includes(option.id) ? many.filter((id) => id !== option.id) : [...many, option.id])
                }
              />
            ))}
          </div>
        </div>
      </Tile>
      <Tile name="PickerMenu" from="packages/rove-ui/src/chat-composer.tsx">
        <div className="relative mt-44 w-full">
          <PickerMenu
            rows={PICKER}
            at={pickAt}
            empty="Nothing matches"
            onHover={setPickAt}
            onPick={(i) => setPicked(PICKER[i]?.name ?? "")}
          />
        </div>
        <span className="font-mono text-meta text-subtle">{picked && `picked: ${picked}`}</span>
      </Tile>
      <Tile name="QueueRows" from="packages/rove-ui/src/chat-composer.tsx" wide>
        <div className="w-full">
          <QueueTray>
            <QueueRows
              items={queue}
              name="Queued"
              tag={() => ({ label: "Queued", plain: true })}
              editLabel="Edit"
              removeLabel="Remove"
              nowLabel="Send now"
              onEdit={() => {}}
              onNow={(item) => setQueue(queue.filter((row) => row.id !== item.id))}
              onRemove={(item) => setQueue(queue.filter((row) => row.id !== item.id))}
            />
          </QueueTray>
          {queue.length === 0 && <span className="text-meta text-subtle">queue is empty</span>}
        </div>
      </Tile>
    </>
  )
}

function Pages() {
  const [cursor, setCursor] = useState(0)
  const [notify, setNotify] = useState(true)
  const [channel, setChannel] = useState("stable")
  const [name, setName] = useState("demo-mac")
  const [keep, setKeep] = useState(14)
  const [did, setDid] = useState("")
  const [project, setProject] = useState("/work/storefront")
  return (
    <>
      <Tile
        name="Group · Row · Toggle · Choice · TextRow · IntRow · ReadOnlyRow"
        from="ui/controls/settings-rows.tsx"
        wide
      >
        <div className="w-full">
          <Group title="Updates" hint="How this computer hears about new versions.">
            <Choice
              label="Release channel"
              hint="Stable is the default."
              value={channel}
              picks={PICKS}
              onPick={setChannel}
            />
            <Toggle label="Notify on updates" hint="Off hides the update chip." checked={notify} onChange={setNotify} />
            <TextRow
              settingId="gallery.name"
              label="Computer name"
              clearLabel="Clear"
              value={name}
              onCommit={setName}
            />
            <IntRow
              settingId="gallery.keep"
              label="Keep transcripts (days)"
              value={keep}
              min={1}
              max={90}
              onCommit={setKeep}
            />
            <ReadOnlyRow label="Daemon" value="rove 0.9.334" note="same build as this page" />
            <Row label="Sign out" hint="Forget this browser's token.">
              <Button onClick={() => setDid("signed out")}>Sign out</Button>
            </Row>
          </Group>
          <span className="font-mono text-meta text-subtle">{did}</span>
        </div>
      </Tile>
      <ShowcaseTile />
      <Tile name="pgRowClass (title + when, second line)" from="ui/shell/page.ts">
        <div className={`${PG_LIST} w-full`}>
          {ISSUES.map((issue, i) => (
            <Button
              key={issue.n}
              variant="row"
              className={`${pgRowClass(cursor === i)} text-left`}
              onClick={() => setCursor(i)}
            >
              <span className={PG_ROW_LINE}>
                <span className={pgRowNameClass(false)}>{issue.title}</span>
                <span className={PG_ROW_WHEN}>{issue.age}</span>
              </span>
              <span className={PG_ROW_SUB}>
                <span className={PG_GROW}>
                  #{issue.n} · {issue.sub}
                </span>
              </span>
            </Button>
          ))}
        </div>
      </Tile>
      <Tile
        name="Page (title, note, tools, primary) · PageEmpty · ProjectPick"
        from="ui/shell/page-frame.tsx, ui/shell/project-pick.tsx"
        wide
      >
        <div className="flex h-72 w-full">
          <Page
            title="Routines"
            note="1 of 4 needs you"
            tools={
              <ProjectPick repos={["/work/storefront", "/work/payments-api"]} value={project} onPick={setProject} />
            }
            primary={{ label: "New routine", onClick: () => setDid("new routine") }}
          >
            <PageEmpty action={{ label: "New routine", onClick: () => setDid("new routine") }}>
              No routines scheduled.
            </PageEmpty>
          </Page>
        </div>
      </Tile>
      <Tile name="Group labels" from="ui/pages/settings.ts, ui/rail/rail.ts, ui/shell/search.ts, ui/pages/machines.ts">
        <div className="flex w-full flex-col gap-1">
          <span className={SETTINGS_GROUP_LABEL}>SETTINGS_GROUP_LABEL</span>
          <span className={projectHead({ moving: false, dragging: false, grab: false })}>projectHead</span>
          <span className={SEARCH_HEAD}>SEARCH_HEAD</span>
          <span className={MC_GROUP}>MC_GROUP</span>
        </div>
      </Tile>
    </>
  )
}

function Phone() {
  const [did, setDid] = useState("")
  return (
    <>
      <Tile name="PhoneGroup · PhoneListRow" from="ui/phone/phone.tsx">
        <div className="w-full">
          <PhoneGroup label="Sessions">
            {SESSIONS.slice(0, 3).map((row) => (
              <PhoneListRow
                key={row.id}
                title={row.title}
                subtitle="payments-api"
                trailing={<span className="text-meta text-subtle">2m</span>}
                onClick={() => setDid(`opened ${row.title}`)}
              />
            ))}
          </PhoneGroup>
        </div>
      </Tile>
      <Tile name="SheetRow" from="packages/rove-ui/src/sheet.tsx">
        <div className="flex w-full flex-col">
          <SheetRow onClick={() => setDid("rename")}>Rename</SheetRow>
          <SheetRow tone="muted" onClick={() => setDid("archive")}>
            Archive
          </SheetRow>
          <SheetRow tone="danger" onClick={() => setDid("delete")}>
            Delete
          </SheetRow>
          <SheetRow tone="cancel" onClick={() => setDid("cancel")}>
            Cancel
          </SheetRow>
        </div>
      </Tile>
      <Tile name="SwipeRow (drag sideways)" from="packages/rove-ui/src/swipe-row.tsx" wide>
        <div className="w-full">
          <SwipeRow
            ground="surface"
            left={{ label: "Archive", tone: "neutral", run: () => setDid("swiped: archive") }}
            right={{ label: "Pin", tone: "accent", run: () => setDid("swiped: pin") }}
          >
            <div className={rowClass({ size: "rail" })}>
              <StatusDots status={st("running")} />
              <span className={ROW_TITLE_RAIL}>Fix the flaky login test</span>
            </div>
          </SwipeRow>
        </div>
        <span className="font-mono text-meta text-subtle">{did}</span>
      </Tile>
    </>
  )
}

export function Lists() {
  return (
    <>
      <Sidebar />
      <Menus />
      <Pages />
      <Phone />
    </>
  )
}
