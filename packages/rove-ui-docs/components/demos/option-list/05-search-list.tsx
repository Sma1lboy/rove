import { SearchList } from "@sma1lboy/rove-ui/option-list.tsx"
import { useState } from "react"

const REPOS = [
  { key: "rove", text: "rove", dim: "~/i/rove" },
  { key: "landing", text: "landing", dim: "~/i/landing" },
  { key: "codefox", text: "codefox", dim: "~/i/codefox" },
]

export default function OptionListSearchList() {
  const [query, setQuery] = useState("")
  const [picked, setPicked] = useState("rove")
  const rows = REPOS.filter((repo) => repo.text.includes(query.toLowerCase())).map((repo) => ({
    ...repo,
    checked: repo.key === picked,
  }))
  return (
    <div className="w-72 rounded-overlay border-hairline border-border/60 bg-popover shadow-popover">
      <SearchList
        autoFocus={false}
        placeholder="Find a repo"
        empty="No repo matches"
        rows={rows}
        query={query}
        onQuery={setQuery}
        onPick={(key) => setPicked(key)}
      />
    </div>
  )
}
