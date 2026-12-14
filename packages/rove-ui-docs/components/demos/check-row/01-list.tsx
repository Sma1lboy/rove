import { CheckRow } from "@sma1lboy/rove-ui/check-row.tsx"
import { IconFolder } from "@tabler/icons-react"
import { useState } from "react"

const REPOS = [
  { name: "rove", subtitle: "~/code/rove" },
  { name: "landing", subtitle: "~/code/landing" },
  { name: "docs", subtitle: "~/code/docs" },
]

export default function CheckRowList() {
  const [picked, setPicked] = useState<readonly string[]>(["rove"])
  return (
    <div className="w-full max-w-sm overflow-hidden rounded-md border border-border bg-card">
      {REPOS.map((repo) => (
        <CheckRow
          key={repo.name}
          icon={<IconFolder className="size-4 flex-none text-muted-foreground" aria-hidden="true" />}
          name={repo.name}
          subtitle={repo.subtitle}
          checked={picked.includes(repo.name)}
          onToggle={() =>
            setPicked(picked.includes(repo.name) ? picked.filter((n) => n !== repo.name) : [...picked, repo.name])
          }
        />
      ))}
    </div>
  )
}
