import { TagsInput } from "@sma1lboy/rove-ui/forms/tags-input.tsx"
import { useState } from "react"

const KNOWN = ["bug", "billing", "design", "docs", "flaky test", "good first issue", "needs repro", "performance"]

export default function TagsInputSuggestions() {
  const [tags, setTags] = useState(["design"])
  return (
    <div className="w-72 max-w-full">
      <TagsInput label="Labels" value={tags} onChange={setTags} suggestions={KNOWN} max={4} className="w-full" />
    </div>
  )
}
