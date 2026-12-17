import { AttachThumbs, type Thumb } from "@sma1lboy/rove-ui/attach.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ChatRow } from "@sma1lboy/rove-ui/chat-row.tsx"
import { CheckRow } from "@sma1lboy/rove-ui/check-row.tsx"
import { Chip } from "@sma1lboy/rove-ui/chip.tsx"
import { ConfirmInline } from "@sma1lboy/rove-ui/confirm-inline.tsx"
import { ConfirmDialog, DialogShell, TextDialog } from "@sma1lboy/rove-ui/dialog.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Fact, Facts } from "@sma1lboy/rove-ui/facts.tsx"
import type { MenuItem, MenuState } from "@sma1lboy/rove-ui/menu-items.ts"
import { Menu } from "@sma1lboy/rove-ui/menu.tsx"
import { NavRow } from "@sma1lboy/rove-ui/nav-row.tsx"
import { SearchList } from "@sma1lboy/rove-ui/option-list.tsx"
import { PhoneGroup, PhoneListRow } from "@sma1lboy/rove-ui/phone.tsx"
import { Popover } from "@sma1lboy/rove-ui/popover.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { Select } from "@sma1lboy/rove-ui/select.tsx"
import { PickSheet, Sheet, SheetRow } from "@sma1lboy/rove-ui/sheet.tsx"
import { Pending, SectionPending, Stale } from "@sma1lboy/rove-ui/stale.tsx"
import { Tabs } from "@sma1lboy/rove-ui/tabs.tsx"
import { type ToastTone, dismissToast, showToast } from "@sma1lboy/rove-ui/toaster.tsx"
import { type MouseEvent, useRef, useState } from "react"
import { Tile } from "./tile.tsx"

const LONG =
  "fix/refunds-round-half-up-and-keep-the-original-currency-when-the-customer-paid-in-a-different-one-than-the-store"
const TOASTS: readonly (readonly [string, ToastTone, string])[] = [
  ["Plain", "info", "Session moved to a new worktree"],
  ["Success", "success", "Pull request #1204 was merged"],
  ["Warning", "warning", "Branch is 12 commits behind main"],
  ["Error", "error", "Push rejected: the remote has commits you do not have"],
  ["Question", "question", "Delete the worktree too?"],
]
const ENGINES = ["Claude", "Codex", "Antigravity"].map((label) => ({ value: label, label }))

function Toasts() {
  const ids = useRef<string[]>([])
  const [acted, setActed] = useState(0)
  const fire = (tone: ToastTone, text: string, more: { action?: boolean; duration?: number } = {}) => {
    const id = `wall-${tone}-${performance.now()}`
    ids.current.push(id)
    showToast(
      { id, tone, text, ...(more.action ? { action: { label: "Open", run: () => setActed((n) => n + 1) } } : {}) },
      { duration: more.duration },
    )
  }
  return (
    <Tile name="Toasts on top of each other" from="packages/rove-ui/src/toaster.tsx">
      {TOASTS.map(([label, tone, text]) => (
        <Button key={label} onClick={() => fire(tone, text)}>
          {label}
        </Button>
      ))}
      <Button onClick={() => fire("success", "PR #1204 was merged", { action: true })}>With an action</Button>
      <Button onClick={() => fire("error", `Could not push ${LONG}`)}>Long text</Button>
      <Button onClick={() => fire("info", "This one stays until you close it", { duration: Number.POSITIVE_INFINITY })}>
        Stays
      </Button>
      <Button
        tone="primary"
        onClick={() => {
          TOASTS.forEach(([, tone, text], i) => setTimeout(() => fire(tone, text, { action: i % 2 === 1 }), i * 250))
        }}
      >
        Five in a row
      </Button>
      <Button
        tone="dangerQuiet"
        onClick={() => {
          for (const id of ids.current.splice(0)) dismissToast(id)
        }}
      >
        Clear all
      </Button>
      <span className="font-mono text-meta text-subtle">
        Hover the stack to spread it. Three show at once. Actions run: {acted}
      </span>
    </Tile>
  )
}

function Layers() {
  const [open, setOpen] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [rename, setRename] = useState(false)
  const [engine, setEngine] = useState("Claude")
  return (
    <Tile name="Dialog with things opening inside it" from="packages/rove-ui/src/dialog.tsx">
      <Button onClick={() => setOpen(true)}>Open the dialog</Button>
      <span className="font-mono text-meta text-subtle">
        Inside: a select, a popover, a toast, a confirm on top, and a form that fails.
      </span>
      {open && (
        <DialogShell title="Session settings" onClose={() => setOpen(false)}>
          <div className="flex flex-wrap items-center gap-2.5">
            <Select label="Engine" value={engine} picks={ENGINES} onPick={setEngine} />
            <Popover label="Branch: main" title="Pick a branch">
              {(close) => (
                <div className="flex flex-col p-1">
                  {["main", "feat/refund-rounding", LONG].map((branch) => (
                    <Button key={branch} variant="row" className="truncate px-2 py-1 text-left" onClick={close}>
                      {branch}
                    </Button>
                  ))}
                </div>
              )}
            </Popover>
            <Button onClick={() => showToast({ id: `in-dialog-${performance.now()}`, tone: "info", text: "Saved" })}>
              Toast from here
            </Button>
            <Button onClick={() => setRename(true)}>Rename (fails)</Button>
            <Button tone="danger" onClick={() => setConfirm(true)}>
              Delete worktree
            </Button>
          </div>
          <p className="m-0 text-meta text-muted-foreground">{LONG}</p>
        </DialogShell>
      )}
      {rename && (
        <TextDialog
          title="Rename branch"
          initial="main"
          submitLabel="Rename"
          onSubmit={async () => {
            await new Promise((done) => setTimeout(done, 900))
            throw new Error("A branch named main already exists.")
          }}
          onClose={() => setRename(false)}
        />
      )}
      {confirm && (
        <ConfirmDialog
          title="Delete this worktree?"
          body="The branch stays. Uncommitted changes are lost."
          confirmLabel="Delete"
          onConfirm={async () => {
            await new Promise((done) => setTimeout(done, 900))
            setOpen(false)
          }}
          onClose={() => setConfirm(false)}
        />
      )}
    </Tile>
  )
}

const DEEP: readonly MenuItem[] = [
  { label: "Rename", key: "r", run: () => {} },
  { label: "Pinned", checked: true, run: () => {} },
  {
    label: "Move to",
    children: [
      { label: "rove", run: () => {} },
      {
        label: "Another machine",
        children: [
          { label: "deck", run: () => {} },
          { label: "win", checked: true, run: () => {} },
          {
            label: "More",
            children: [
              { label: "Add a machine…", run: () => {} },
              { label: LONG, run: () => {} },
            ],
          },
        ],
      },
    ],
  },
  { label: LONG, run: () => {} },
  { label: "Delete worktree", danger: true, section: "Danger", run: () => {} },
]
const MANY: readonly MenuItem[] = Array.from({ length: 40 }, (_, i) => ({ label: `Session ${i + 1}`, run: () => {} }))

function Menus() {
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [sheet, setSheet] = useState(false)
  const [pick, setPick] = useState(false)
  const [engine, setEngine] = useState("Claude")
  const at = (items: readonly MenuItem[]) => (e: MouseEvent<HTMLButtonElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    setMenu({ x: box.left, y: box.bottom + 4, target: e.currentTarget, items })
  }
  return (
    <Tile name="Menus and sheets, nested and long" from="packages/rove-ui/src/menu.tsx">
      <Button onClick={at(DEEP)}>Menu, four levels deep</Button>
      <Button onClick={at(MANY)}>Menu with 40 rows</Button>
      <Button onClick={at([])}>Empty menu (opens nothing)</Button>
      <Button onClick={() => setSheet(true)}>Sheet that opens a sheet</Button>
      <span className="font-mono text-meta text-subtle">Engine: {engine}</span>
      <Menu state={menu} onClose={() => setMenu(null)} />
      {sheet && (
        <Sheet label="Session actions" title={LONG} onClose={() => setSheet(false)}>
          {() => (
            <div className="flex flex-col px-3 pb-1">
              <SheetRow onClick={() => setPick(true)}>Switch engine…</SheetRow>
              <SheetRow
                tone="muted"
                onClick={() => showToast({ id: `in-sheet-${performance.now()}`, tone: "success", text: "Copied" })}
              >
                Copy branch name (toast over the sheet)
              </SheetRow>
              <SheetRow tone="danger" onClick={() => setSheet(false)}>
                Delete worktree
              </SheetRow>
            </div>
          )}
        </Sheet>
      )}
      {pick && (
        <PickSheet title="Engine" value={engine} picks={ENGINES} onPick={setEngine} onClose={() => setPick(false)} />
      )}
    </Tile>
  )
}

function LongText() {
  const [tab, setTab] = useState("a")
  const [on, setOn] = useState(true)
  return (
    <Tile name="Long text in two narrow boxes" from="packages/rove-ui/src" wide>
      <div className="flex w-72 flex-col gap-2.5 self-start rounded-sm border-hairline border-line p-2">
        <Button className="max-w-full">
          <span className="truncate">{LONG}</span>
        </Button>
        <Tabs
          boxed
          tabs={["a", "b", "c", "d", "e"].map((id) => ({ id, label: `Terminal ${id} with a long name` }))}
          value={tab}
          onChange={setTab}
        />
        <Chip tone="warning" className="max-w-full truncate">
          {LONG}
        </Chip>
        <NavRow active onSelect={() => {}}>
          {LONG}
        </NavRow>
        <CheckRow icon={null} name={LONG} subtitle={LONG} checked={on} onToggle={() => setOn(!on)} />
        <ChatRow lead="failed">Run bun test {LONG}</ChatRow>
        <Facts>
          <Fact term="Branch">{LONG}</Fact>
          <Fact term="Path" warn>
            /Users/someone/.rove/worktrees/payments-api/{LONG}
          </Fact>
        </Facts>
      </div>
      <div className="flex w-72 flex-col gap-2.5 self-start rounded-sm border-hairline border-line p-2">
        <PhoneGroup label={LONG}>
          <PhoneListRow title={LONG} subtitle={LONG} trailing={<Chip>2m</Chip>} onClick={() => {}} />
        </PhoneGroup>
        <ConfirmInline
          title={`Delete ${LONG}?`}
          body={`${LONG} has uncommitted changes that will be lost.`}
          action="Delete worktree and branch"
          tone="danger"
          busy={false}
          onCancel={() => {}}
          onConfirm={() => {}}
        />
        <ErrorLine>Could not reach the daemon while pushing {LONG}</ErrorLine>
      </div>
    </Tile>
  )
}

const LOADS = ["loading", "empty", "failed", "stale", "loaded"].map((value) => ({ value, label: value }))
const FILES: readonly Thumb[] = Array.from({ length: 14 }, (_, i) => ({
  id: `f${i}`,
  name: i % 3 ? `screenshot-${i}.png` : `trace-${i}.log`,
  size: 2048 * (i + 1),
  pending: i > 10,
}))

function Loads() {
  const [load, setLoad] = useState("loading")
  const [query, setQuery] = useState("nothing matches this")
  const [files, setFiles] = useState(FILES)
  const rows = ["rove", "landing", "codefox"]
    .filter((name) => load !== "empty" && name.includes(query))
    .map((name) => ({ key: name, text: name, dim: `~/i/${name}` }))
  return (
    <Tile name="Loading, empty, failed, stale" from="packages/rove-ui/src/stale.tsx">
      <Segmented label="State" value={load} picks={LOADS} onPick={setLoad} />
      <div className="flex w-full flex-col gap-2.5">
        {load === "loading" || load === "failed" ? (
          <>
            <SectionPending
              failed={load === "failed"}
              error="the daemon is not running"
              rows={3}
              onRetry={() => setLoad("loaded")}
            />
            {load === "loading" && <Pending rows={1} className="w-48" />}
          </>
        ) : (
          <Stale stale={load === "stale"}>
            <div className="w-72">
              <SearchList
                placeholder="Find a repo"
                empty="No repo matches"
                rows={rows}
                query={load === "empty" ? "" : query}
                onQuery={setQuery}
                onPick={() => {}}
              />
            </div>
          </Stale>
        )}
        <AttachThumbs items={files} onRemove={(id) => setFiles(files.filter((file) => file.id !== id))} />
        <Button size="sm" onClick={() => setFiles(files.length ? [] : FILES)}>
          {files.length ? "Remove every attachment" : "Attach 14 files"}
        </Button>
      </div>
    </Tile>
  )
}

export function StressTiles() {
  return (
    <>
      <Toasts />
      <Layers />
      <Menus />
      <Loads />
      <LongText />
    </>
  )
}
