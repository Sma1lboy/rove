"use client"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { MENU_SEP, menuItemClass, menuKeyClass } from "@sma1lboy/rove-ui/menu.tsx"
import { OptionList } from "@sma1lboy/rove-ui/option-list.tsx"
import { SheetCheck, SheetRow } from "@sma1lboy/rove-ui/sheet.tsx"
import type { ReactNode } from "react"

const none = () => {}
const FLOAT = "rounded-overlay border-hairline border-border/60 bg-popover shadow-popover"

export function StillMenu() {
  return (
    <div className={`${FLOAT} flex w-52 flex-col p-1.5`}>
      <span className={menuItemClass({ selected: true })}>
        Rename<span className={menuKeyClass({ selected: true })}>r</span>
      </span>
      <span className={`${menuItemClass({})} narrow:hidden touch:hidden`}>
        Open in terminal<span className={menuKeyClass({})}>t</span>
      </span>
      <hr className={MENU_SEP} />
      <span className={menuItemClass({ danger: true })}>Delete session</span>
    </div>
  )
}

function StillSheet({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-full w-56 flex-col justify-end self-end overflow-hidden rounded-t-panel bg-canvas px-2 pt-8">
      <div className="flex flex-col rounded-t-overlay bg-popover px-2 pb-2 shadow-popover">
        <span className="mx-auto mt-2 mb-1 h-1 w-9 rounded-full bg-border-strong" />
        {children}
      </div>
    </div>
  )
}

export const OVERLAY_THUMBS: Record<string, ReactNode> = {
  menu: <StillMenu />,
  popover: (
    <div className="flex flex-col items-start gap-2">
      <div className={`${FLOAT} flex w-48 flex-col gap-1 p-3`}>
        <span className="font-medium text-body">Context</span>
        <span className="text-meta text-muted-foreground">Clears when you start a new session.</span>
      </div>
      <Button size="sm">Context</Button>
    </div>
  ),
  "option-list": (
    <div className={`${FLOAT} w-52 overflow-hidden`}>
      <OptionList
        autoFocus={false}
        heading="Engine"
        value="claude"
        options={[
          { id: "claude", label: "Claude" },
          { id: "codex", label: "Codex" },
        ]}
        onPick={none}
      />
    </div>
  ),
  dialog: (
    <div className="flex w-60 flex-col gap-2 rounded-overlay border-hairline border-border/60 bg-popover p-4 shadow-popover">
      <span className="font-semibold text-body">Delete this worktree?</span>
      <span className="text-meta text-muted-foreground">The branch stays.</span>
      <span className="mt-1 flex justify-end gap-2">
        <Button size="sm">Cancel</Button>
        <Button size="sm" tone="danger">
          Delete
        </Button>
      </span>
    </div>
  ),
  tooltip: (
    <div className="flex flex-col items-center gap-2">
      <span className={`${FLOAT} px-2.5 py-1.5 text-meta`}>Starts in a new worktree</span>
      <Button>New session</Button>
    </div>
  ),
  sheet: (
    <StillSheet>
      <SheetRow>
        Claude <SheetCheck />
      </SheetRow>
      <SheetRow>Codex</SheetRow>
    </StillSheet>
  ),
  "menu-sheet": (
    <StillSheet>
      <SheetRow>Rename</SheetRow>
      <SheetRow tone="danger">Delete session</SheetRow>
    </StillSheet>
  ),
}
