import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { CardHead } from "@sma1lboy/rove-ui/card-head.tsx"
import { CountBadge } from "@sma1lboy/rove-ui/count-badge.tsx"
import { DIALOG_BODY, INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { MenuBackRow } from "@sma1lboy/rove-ui/option-list.tsx"
import { NavButton } from "@sma1lboy/rove-ui/phone.tsx"
import { PickSheet, SHEET_LIST, Sheet, SheetRow } from "@sma1lboy/rove-ui/sheet.tsx"
import { useState } from "react"
import { BranchesMenu, ChipPopover, ChoiceMenu, SearchList } from "../new-session/new-session-menus.tsx"
import { isNarrow } from "../shell/layout.ts"
import { type MenuItem, type ToastTone, closeDialog, dialog, menu, toast } from "../ui.ts"
import { ChipRow } from "../ui/controls/chip-row.tsx"
import { ConfirmInline } from "../ui/controls/confirm-inline.tsx"
import { ChoiceDialog, ConfirmDialog, DialogActions, DialogShell, TextDialog } from "../ui/controls/dialogs.tsx"
import { MoreButton } from "../ui/controls/more-button.tsx"
import { DialogClose } from "../ui/controls/nav-button.tsx"
import { RolePick } from "../ui/controls/role-pick.tsx"
import { Tile } from "./tile.tsx"

const wait = () => new Promise<void>((done) => setTimeout(done, 400))

const ENGINES = [
  { id: "claude", label: "Claude Code", note: "signed in" },
  { id: "codex", label: "Codex", note: "signed in" },
  { id: "antigravity", label: "Antigravity", dim: true, note: "not installed" },
]

const REPOS = [
  { key: "rove", text: "rove", dim: "~/i/rove" },
  { key: "payments", text: "payments-api", dim: "~/work/payments-api" },
  { key: "landing", text: "landing", dim: "~/i/landing" },
  { key: "notes", text: "field-notes", dim: "~/i/field-notes" },
]

const TONES: readonly ToastTone[] = ["info", "success", "warning", "error", "question"]

function Echo({ text }: { text: string }) {
  return <span className="font-mono text-meta text-subtle">{text}</span>
}

function Dialogs() {
  const [said, setSaid] = useState("nothing yet")
  const done = (text: string) => async () => {
    await wait()
    setSaid(text)
  }
  return (
    <Tile name="TextDialog, ConfirmDialog, ChoiceDialog, DialogShell" from="ui/controls/dialogs.tsx" wide>
      <Button
        onClick={() =>
          dialog.set(
            <TextDialog
              title="Rename session (type fail to see the error)"
              initial="Refund flow"
              submitLabel="rename"
              onSubmit={async (value) => {
                if (value === "fail") throw new Error("Rename failed: that name is taken.")
                done(`renamed to: ${value}`)()
              }}
            />,
          )
        }
      >
        Text
      </Button>
      <Button
        onClick={() =>
          dialog.set(
            <TextDialog
              title="Field note"
              multiline
              submitLabel="save"
              onSubmit={async (value) => done(`saved ${value.length} characters`)()}
            />,
          )
        }
      >
        Text, several lines
      </Button>
      <Button
        onClick={() =>
          dialog.set(
            <ConfirmDialog
              title="Delete session"
              body={"Refund flow\nIts worktree and branch stay."}
              confirmLabel="delete"
              secondary={{ label: "delete with branch", onConfirm: done("deleted with its branch") }}
              onConfirm={done("deleted")}
            />,
          )
        }
      >
        Confirm, two answers
      </Button>
      <Button
        onClick={() =>
          dialog.set(
            <ConfirmDialog
              title="Delete worktree"
              body="payments-api has changes that are not committed."
              confirmLabel="delete"
              onConfirm={async () => {
                await wait()
                throw new Error("the worktree has uncommitted changes")
              }}
              escalate={{
                when: () => true,
                label: "delete anyway",
                run: done("deleted anyway"),
              }}
            />,
          )
        }
      >
        Confirm that is refused
      </Button>
      <Button
        onClick={() =>
          dialog.set(
            <ChoiceDialog
              title="Move to"
              current="doing"
              choices={[
                { value: "todo", label: "To do" },
                { value: "doing", label: "In progress" },
                { value: "done", label: "Done" },
              ]}
              onPick={async (value) => done(`moved to: ${value}`)()}
            />,
          )
        }
      >
        Choice
      </Button>
      <Button
        onClick={() =>
          dialog.set(
            <DialogShell title="A shell with its own body" wide>
              <form
                className={DIALOG_BODY}
                onSubmit={(e) => {
                  e.preventDefault()
                  setSaid("shell submitted")
                  closeDialog()
                }}
              >
                <p className="text-muted-foreground">DialogShell gives the frame, title, close button and Escape.</p>
                <input className={INPUT} aria-label="Anything" placeholder="Anything" />
                <DialogActions busy={false} submitLabel="done" />
              </form>
            </DialogShell>,
          )
        }
      >
        Shell + DialogActions
      </Button>
      <Echo text={`last answer: ${said}`} />
    </Tile>
  )
}

function Menus() {
  const [said, setSaid] = useState("nothing yet")
  const [pinned, setPinned] = useState(false)
  const items: readonly MenuItem[] = [
    { label: "Rename", key: "R", run: () => setSaid("Rename") },
    { label: "Pinned", checked: pinned, run: () => setPinned(!pinned) },
    {
      label: "Move to",
      children: [
        { label: "To do", run: () => setSaid("Move to: To do") },
        { label: "Done", run: () => setSaid("Move to: Done") },
      ],
    },
    { label: "Delete", danger: true, section: "danger", run: () => setSaid("Delete") },
  ]
  return (
    <>
      <Tile name="Menu (MenuSheet on a phone)" from="packages/rove-ui/src/menu.tsx, menu-sheet.tsx">
        <Button
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect()
            menu.set({ x: box.left, y: box.bottom + 4, items, target: e.currentTarget })
          }}
        >
          Session actions
        </Button>
        <Echo text={`picked: ${said}${pinned ? ", pinned" : ""}`} />
      </Tile>
      <Tile name="MoreButton" from="ui/controls/more-button.tsx">
        <MoreButton label="More for Demo Mac" items={items} />
      </Tile>
      <Tile name="toast" from="ui.ts, ui/controls/toaster.tsx">
        {TONES.map((tone) => (
          <Button key={tone} onClick={() => toast(`A ${tone} toast`, tone)}>
            {tone}
          </Button>
        ))}
        <Button
          onClick={() => toast("Session deleted", "info", { label: "Undo", run: () => toast("Restored", "success") })}
        >
          with an action
        </Button>
      </Tile>
    </>
  )
}

function Popovers() {
  const [engine, setEngine] = useState("claude")
  const [many, setMany] = useState<readonly string[]>(["claude"])
  const [repo, setRepo] = useState("rove")
  const [query, setQuery] = useState("")
  const [branch, setBranch] = useState("fix/refund-rounding")
  const [base, setBase] = useState("main")
  const [chip, setChip] = useState("worktree")
  const [role, setRole] = useState("watch")
  const [depth, setDepth] = useState(1)
  return (
    <>
      <Tile name="ChipPopover + ChoiceMenu" from="new-session-menus.tsx">
        <ChipPopover chat field="engine" title="Engine" label={ENGINES.find((e) => e.id === engine)?.label}>
          {(close) => (
            <ChoiceMenu
              heading="Engine"
              options={ENGINES}
              value={engine}
              digits
              onPick={(id) => {
                setEngine(id)
                close()
              }}
            />
          )}
        </ChipPopover>
        <ChipPopover chat field="engines" title="Engines" label={`${many.length} engines`}>
          {() => (
            <ChoiceMenu
              heading="Run on several"
              options={ENGINES}
              value={many[0] ?? ""}
              values={many}
              onPick={(id) => setMany(many.includes(id) ? many.filter((one) => one !== id) : [...many, id])}
            />
          )}
        </ChipPopover>
      </Tile>
      <Tile name="ChipPopover + SearchList" from="new-session-menus.tsx">
        <ChipPopover chat field="repo" title="Workspace" label={REPOS.find((r) => r.key === repo)?.text}>
          {(close) => (
            <SearchList
              placeholder="Find a workspace"
              empty="No workspace matches"
              rows={REPOS.filter((r) => r.text.includes(query)).map((r) => ({ ...r, checked: r.key === repo }))}
              pinned={{ key: "open", text: "Open a folder…" }}
              query={query}
              onQuery={setQuery}
              onPick={(key) => {
                if (key !== "open") setRepo(key)
                close()
              }}
            />
          )}
        </ChipPopover>
      </Tile>
      <Tile name="BranchesMenu" from="new-session-menus.tsx">
        <ChipPopover chat field="branch" title="Branch" label={`${branch} from ${base}`}>
          {() => (
            <BranchesMenu
              repos={[
                {
                  path: "/rove",
                  name: "rove",
                  primary: true,
                  branches: ["main", "next", "fix/login"],
                  current: "main",
                  base,
                },
              ]}
              branch={branch}
              onBranch={setBranch}
              onBase={(_, ref) => setBase(ref)}
            />
          )}
        </ChipPopover>
      </Tile>
      <Tile name="RolePick" from="role-pick.tsx">
        <div className="w-96">
          <RolePick
            label="What they can do"
            value={role}
            onChange={setRole}
            choices={[
              { id: "watch", label: "Watch", note: "They see the conversation live." },
              { id: "work", label: "Work together", note: "They also message the agent themselves." },
            ]}
          />
        </div>
      </Tile>
      <Tile name="ChipRow, MenuBackRow" from="chip-row.tsx, packages/rove-ui/src/option-list.tsx">
        <ChipRow
          label="Where it runs"
          field="place"
          value={chip}
          onChange={setChip}
          choices={[
            { id: "worktree", label: "New worktree" },
            { id: "here", label: "This folder" },
            { id: "sandbox", label: "Sandbox", dim: true },
          ]}
        />
        <div className="w-56 rounded-overlay border-hairline border-line bg-popover p-1">
          <MenuBackRow label={depth === 1 ? "Models" : "Effort"} onClick={() => setDepth(depth === 1 ? 2 : 1)} />
          <p className="m-0 px-2 py-1 text-meta text-subtle">Press the row to go back a level.</p>
        </div>
      </Tile>
    </>
  )
}

function Sheets() {
  const [open, setOpen] = useState<"sheet" | "pick" | null>(null)
  const [size, setSize] = useState(13)
  const [said, setSaid] = useState("nothing yet")
  const [count, setCount] = useState(3)
  return (
    <>
      <Tile name="Sheet, PickSheet" from="packages/rove-ui/src/sheet.tsx">
        <Button onClick={() => setOpen("sheet")}>Bottom sheet</Button>
        <Button onClick={() => setOpen("pick")}>Pick sheet, {size}px</Button>
        <Echo text={`picked: ${said}`} />
        {open === "sheet" && (
          <Sheet label="Session" title="Refund flow" onClose={() => setOpen(null)}>
            {(close) => (
              <div className={SHEET_LIST}>
                {["Rename", "Archive"].map((label) => (
                  <SheetRow
                    key={label}
                    onClick={() => {
                      setSaid(label)
                      close()
                    }}
                  >
                    {label}
                  </SheetRow>
                ))}
                <SheetRow
                  tone="danger"
                  onClick={() => {
                    setSaid("Delete")
                    close()
                  }}
                >
                  Delete
                </SheetRow>
                <SheetRow tone="cancel" onClick={close}>
                  Cancel
                </SheetRow>
              </div>
            )}
          </Sheet>
        )}
        {open === "pick" && (
          <PickSheet
            title="Text size"
            value={size}
            picks={[12, 13, 14, 16].map((value) => ({ value, label: `${value}px` }))}
            onPick={setSize}
            onClose={() => setOpen(null)}
          />
        )}
      </Tile>
      <Tile name="NavButton, CountBadge, DialogClose" from="ui/controls/nav-button.tsx">
        <NavButton kind="back" label="Back" onClick={() => setCount(count + 1)} />
        <NavButton kind="close" label="Close" onClick={() => setCount(0)} />
        <span className="relative inline-block size-6 rounded-item bg-inset">
          <CountBadge count={count} />
        </span>
        <DialogClose onClick={() => setCount(0)} />
      </Tile>
    </>
  )
}

function InlineConfirm() {
  const [asking, setAsking] = useState(() => !isNarrow())
  const [title, setTitle] = useState(false)
  const done = (text: string) => {
    setAsking(false)
    toast(text)
  }
  return (
    <Tile name="ConfirmInline" from="ui/controls/confirm-inline.tsx">
      <div className="flex w-full flex-col gap-2">
        <div className="flex gap-2">
          <Button onClick={() => setAsking(true)}>Disconnect…</Button>
          <Button onClick={() => setTitle(!title)}>{title ? "Without a title" : "With a title"}</Button>
        </div>
        {asking && (
          <ConfirmInline
            title={title ? "Restart the daemon" : undefined}
            body={
              title
                ? "Every session keeps running. The page reconnects by itself."
                : "Sessions on this computer stop seeing your GitHub account."
            }
            action={title ? "Restart" : "Disconnect"}
            tone={title ? "primary" : "danger"}
            onCancel={() => done("Cancelled")}
            onConfirm={() => done("Confirmed")}
          />
        )}
      </div>
    </Tile>
  )
}

function CardHeads() {
  const [on, setOn] = useState(true)
  return (
    <Tile name="CardHead" from="packages/rove-ui/src/card-head.tsx">
      <div className="flex w-full flex-col gap-4">
        <CardHead
          mark={<Icon name="settings" size="xl" />}
          name="GitHub"
          badge={<span className="text-meta text-muted-foreground">{on ? "@octocat" : "not connected"}</span>}
          note="Pull requests, checks and issues for your sessions."
        >
          <Button onClick={() => setOn(!on)}>{on ? "Disconnect" : "Connect"}</Button>
        </CardHead>
        <CardHead name="Phone" note="Pair a phone to follow sessions away from this computer." />
      </div>
    </Tile>
  )
}

function Errors() {
  const [failed, setFailed] = useState(true)
  return (
    <Tile name="ErrorLine" from="packages/rove-ui/src/error-line.tsx">
      <div className="flex w-full flex-col items-start gap-2">
        <Button onClick={() => setFailed(!failed)}>{failed ? "Clear the error" : "Fail"}</Button>
        <ErrorLine>{failed && "Could not reach GitHub: the token was rejected."}</ErrorLine>
        <ErrorLine>{failed && "The same line, small, inside a settings card."}</ErrorLine>
      </div>
    </Tile>
  )
}

export function OverlayTiles() {
  return (
    <>
      <Dialogs />
      <InlineConfirm />
      <CardHeads />
      <Errors />
      <Menus />
      <Popovers />
      <Sheets />
    </>
  )
}
