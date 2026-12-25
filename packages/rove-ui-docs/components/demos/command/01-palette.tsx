import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { CommandPalette, useCommandKey } from "@sma1lboy/rove-ui/forms/command.tsx"
import { useState } from "react"

const SECTIONS = [
  {
    heading: "Suggested",
    items: [
      { value: "new", label: "New session", icon: "add", shortcut: "mod+n" },
      { value: "pr", label: "Open a pull request", icon: "git-pull-request" },
      { value: "theme", label: "Change theme", icon: "palette", keywords: ["dark", "light"] },
    ],
  },
  {
    heading: "Recent sessions",
    items: [
      { value: "s1", label: "Round refunds to the cent", icon: "message", note: "fix/refund-rounding" },
      { value: "s2", label: "把登录页的验证码输入框换成六格", icon: "message", note: "feat/otp" },
      { value: "s3", label: "Bump Bun to 1.3.13 and fix the lockfile", icon: "message", note: "chore/bump-bun" },
    ],
  },
] as const

export default function CommandPaletteDemo() {
  const [open, setOpen] = useState(false)
  const [ran, setRan] = useState("")
  useCommandKey(() => setOpen((now) => !now))
  return (
    <div className="flex flex-col items-center gap-2">
      <Button onClick={() => setOpen(true)}>Open the palette</Button>
      <span className="font-sans text-meta text-subtle-foreground">{ran ? `Ran ${ran}` : "Or press ⌘K"}</span>
      <CommandPalette
        open={open}
        onClose={() => setOpen(false)}
        label="Command palette"
        sections={SECTIONS}
        onRun={setRan}
      />
    </div>
  )
}
