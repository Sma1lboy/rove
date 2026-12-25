import { CommandMenu } from "@sma1lboy/rove-ui/forms/command.tsx"
import { useEffect, useState } from "react"

const BRANCHES = [
  "main",
  "fix/refund-rounding",
  "feat/otp-login",
  "feat/command-palette",
  "chore/bump-bun",
  "docs/连接器配置说明",
  "release/2026-12",
]

export default function CommandRemoteSearch() {
  const [text, setText] = useState("")
  const [found, setFound] = useState(BRANCHES.slice(0, 4))
  const [loading, setLoading] = useState(false)
  const [ran, setRan] = useState("")
  useEffect(() => {
    setLoading(true)
    const timer = setTimeout(() => {
      setFound(BRANCHES.filter((name) => name.includes(text.trim().toLowerCase())).slice(0, 4))
      setLoading(false)
    }, 500)
    return () => clearTimeout(timer)
  }, [text])
  return (
    <div className="flex w-full max-w-md flex-col gap-2">
      <div className="overflow-hidden rounded-overlay border-hairline border-border/60 bg-popover shadow-popover">
        <CommandMenu
          label="Find a branch on origin"
          placeholder="Find a branch on origin"
          sections={
            found.length > 0
              ? [
                  {
                    heading: "Branches on origin",
                    items: found.map((name) => ({ value: name, label: name, icon: "git-branch" })),
                  },
                ]
              : []
          }
          onType={setText}
          loading={loading}
          empty="No branch on origin has that name."
          onRun={setRan}
        />
      </div>
      <span className="pl-3 font-sans text-meta text-subtle-foreground">
        {ran ? `Checked out ${ran}.` : "Type to search, and the list waits for the server."}
      </span>
    </div>
  )
}
