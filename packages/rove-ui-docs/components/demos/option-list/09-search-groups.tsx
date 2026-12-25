import { SearchList } from "@sma1lboy/rove-ui/option-list.tsx"
import { useState } from "react"

const RECENT = [
  { key: "rove", text: "rove", dim: "~/i/rove" },
  { key: "landing", text: "landing", dim: "~/i/landing" },
]
const OTHER = [
  { key: "codefox", text: "codefox", dim: "~/i/codefox" },
  { key: "artifact-share", text: "artifact-share", dim: "~/i/artifact-share" },
]

export default function OptionListSearchGroups() {
  const [query, setQuery] = useState("")
  const [picked, setPicked] = useState("rove")
  const match = (repo: { text: string }) => repo.text.includes(query.toLowerCase())
  return (
    <div className="w-72 rounded-overlay border-hairline border-border/60 bg-popover shadow-popover">
      <SearchList
        autoFocus={false}
        placeholder="Find a repo"
        empty="No repo matches"
        rows={RECENT.filter(match).map((repo) => ({ ...repo, checked: repo.key === picked }))}
        more={OTHER.filter(match).map((repo) => ({ ...repo, checked: repo.key === picked }))}
        moreLabel="Other folders"
        pinned={{ key: "browse", text: "Choose a folder…" }}
        hint="Arrow keys move through the rows."
        query={query}
        onQuery={setQuery}
        onPick={(key) => key !== "browse" && setPicked(key)}
      />
    </div>
  )
}
