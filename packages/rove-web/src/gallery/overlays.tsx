import { IconSettings } from "@tabler/icons-react"
import { useState } from "react"
import { ChipRow } from "../chip-row.tsx"
import { BranchesMenu, ChipPopover, ChoiceMenu, SearchList } from "../new-session-menus.tsx"
import { type MenuItem, type ToastTone, closeDialog, dialog, menu, toast } from "../ui.ts"
import { Button } from "../ui/button.tsx"
import { ConfirmInline } from "../ui/confirm-inline.tsx"
import { ConnectorHead } from "../ui/connector-head.tsx"
import { ChoiceDialog, ConfirmDialog, DialogActions, DialogShell, TextDialog } from "../ui/dialogs.tsx"
import { ErrorLine } from "../ui/error-line.tsx"
import { MenuBackRow } from "../ui/menu-back.tsx"
import { BarCapsule, CountBadge, DialogClose, NavButton } from "../ui/nav-button.tsx"
import { DIALOG_BODY } from "../ui/overlay.ts"
import { PickSheet, SHEET_LIST, Sheet, SheetRow } from "../ui/sheet.tsx"
import { INPUT } from "../ui/text.ts"
import { Tile } from "./tile.tsx"

const wait = () => new Promise<void>((done) => setTimeout(done, 400))

const ENGINES = [
  { id: "claude", label: "Claude Code", note: "signed in" },
  { id: "codex", label: "Codex", note: "signed in" },
  { id: "gemini", label: "Gemini", dim: true, note: "not installed" },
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
    <Tile name="TextDialog, ConfirmDialog, ChoiceDialog, DialogShell" from="ui/dialogs.tsx" wide>
      <Button
        variant="action"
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
        variant="action"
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
        variant="action"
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
        variant="action"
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
        variant="action"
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
        variant="action"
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
                <p className="text-muted">DialogShell gives the frame, title, close button and Escape.</p>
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
      <Tile name="ContextMenu (MenuSheet on a phone)" from="overlays.tsx, menu-sheet.tsx">
        <Button
          variant="action"
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect()
            menu.set({ x: box.left, y: box.bottom + 4, items, target: e.currentTarget })
          }}
        >
          Session actions
        </Button>
        <Echo text={`picked: ${said}${pinned ? ", pinned" : ""}`} />
      </Tile>
      <Tile name="toast" from="ui.ts, ui/toaster.tsx">
        {TONES.map((tone) => (
          <Button key={tone} variant="action" onClick={() => toast(`A ${tone} toast`, tone)}>
            {tone}
          </Button>
        ))}
        <Button
          variant="action"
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
      <Tile name="ChipRow, MenuBackRow" from="chip-row.tsx, ui/menu-back.tsx">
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
        <div className="w-56 rounded-md border-hairline border-line bg-raised p-1">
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
      <Tile name="Sheet, PickSheet" from="ui/sheet.tsx">
        <Button variant="action" onClick={() => setOpen("sheet")}>
          Bottom sheet
        </Button>
        <Button variant="action" onClick={() => setOpen("pick")}>
          Pick sheet, {size}px
        </Button>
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
      <Tile name="NavButton, BarCapsule, CountBadge, DialogClose" from="ui/nav-button.tsx">
        <NavButton kind="back" label="Back" onClick={() => setCount(count + 1)} />
        <NavButton kind="close" label="Close" onClick={() => setCount(0)} />
        <BarCapsule
          settings={{
            label: "Settings",
            onClick: () => setCount(0),
            glyph: <IconSettings className="size-5.5" aria-hidden="true" />,
          }}
          inbox={{ label: "Inbox", onClick: () => setCount(count + 1), count }}
        />
        <span className="relative inline-block size-6 rounded-sm bg-raised">
          <CountBadge count={count} />
        </span>
        <DialogClose onClick={() => setCount(0)} />
      </Tile>
    </>
  )
}

function InlineConfirm() {
  const [asking, setAsking] = useState(true)
  const [title, setTitle] = useState(false)
  const done = (text: string) => {
    setAsking(false)
    toast(text)
  }
  return (
    <Tile name="ConfirmInline" from="ui/confirm-inline.tsx">
      <div className="flex w-full flex-col gap-2.5">
        <div className="flex gap-2.5">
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
            variant={title ? "filled" : "danger"}
            onCancel={() => done("Cancelled")}
            onConfirm={() => done("Confirmed")}
          />
        )}
      </div>
    </Tile>
  )
}

function CardHead() {
  const [on, setOn] = useState(true)
  return (
    <Tile name="ConnectorHead" from="ui/connector-head.tsx">
      <div className="flex w-full flex-col gap-4">
        <ConnectorHead
          mark={<IconSettings className="size-7 flex-none" stroke={1.5} aria-hidden="true" />}
          name="GitHub"
          badge={<span className="text-meta text-muted">{on ? "@octocat" : "not connected"}</span>}
          note="Pull requests, checks and issues for your sessions."
        >
          <Button onClick={() => setOn(!on)}>{on ? "Disconnect" : "Connect"}</Button>
        </ConnectorHead>
        <ConnectorHead name="Phone" note="Pair a phone to follow sessions away from this computer." />
      </div>
    </Tile>
  )
}

function Errors() {
  const [failed, setFailed] = useState(true)
  return (
    <Tile name="ErrorLine" from="ui/error-line.tsx">
      <div className="flex w-full flex-col items-start gap-2.5">
        <Button onClick={() => setFailed(!failed)}>{failed ? "Clear the error" : "Fail"}</Button>
        <ErrorLine>{failed && "Could not reach GitHub: the token was rejected."}</ErrorLine>
        <ErrorLine className="m-0 text-meta">{failed && "The same line, small, inside a settings card."}</ErrorLine>
      </div>
    </Tile>
  )
}

export function OverlayTiles() {
  return (
    <>
      <Dialogs />
      <InlineConfirm />
      <CardHead />
      <Errors />
      <Menus />
      <Popovers />
      <Sheets />
    </>
  )
}
