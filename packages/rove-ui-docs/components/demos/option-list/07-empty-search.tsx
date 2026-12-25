import { SearchList } from "@sma1lboy/rove-ui/option-list.tsx"
import { useState } from "react"

const REPOS = [
  { key: "rove", text: "rove", dim: "~/i/rove" },
  { key: "landing", text: "landing", dim: "~/i/landing" },
]

export default function OptionListEmptySearch() {
  const [query, setQuery] = useState("staging")
  return (
    <div className="w-72 rounded-overlay border-hairline border-border/60 bg-popover shadow-popover">
      <SearchList
        autoFocus={false}
        placeholder="Find a repo"
        empty="No repo matches"
        rows={REPOS.filter((repo) => repo.text.includes(query.toLowerCase()))}
        query={query}
        onQuery={setQuery}
        onPick={() => {}}
      />
    </div>
  )
}
