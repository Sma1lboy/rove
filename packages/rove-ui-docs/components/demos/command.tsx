import { CommandMenu } from "@sma1lboy/rove-ui/forms/command.tsx"
import { useState } from "react"

const SECTIONS = [
  {
    heading: "Sessions",
    items: [
      { value: "new", label: "New session", icon: "add", shortcut: "mod+n" },
      { value: "fork", label: "Fork this session", icon: "git-fork", note: "keeps your changes" },
      { value: "stop", label: "Stop the agent", icon: "hand-stop", shortcut: "mod+." },
    ],
  },
  {
    heading: "Go to",
    items: [
      { value: "inbox", label: "Inbox", icon: "inbox", note: "3 waiting", keywords: ["questions"] },
      { value: "board", label: "Board", icon: "layout-kanban" },
      { value: "settings", label: "Settings", icon: "settings", shortcut: "mod+," },
    ],
  },
  {
    heading: "Danger",
    items: [{ value: "delete", label: "Delete this session", icon: "delete", danger: true }],
  },
] as const

export default function CommandDemo() {
  const [ran, setRan] = useState("Nothing yet")
  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <div className="overflow-hidden rounded-overlay border-hairline border-border/60 bg-popover shadow-popover">
        <CommandMenu label="Commands" sections={SECTIONS} onRun={setRan} className="max-h-80" />
      </div>
      <p className="m-0 text-center font-sans text-meta text-subtle-foreground">Last run: {ran}</p>
    </div>
  )
}
