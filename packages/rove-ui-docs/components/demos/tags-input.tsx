import { TagsInput } from "@sma1lboy/rove-ui/forms/tags-input.tsx"
import { useState } from "react"

export default function TagsInputDemo() {
  const [tags, setTags] = useState(["bug", "billing"])
  return (
    <div className="w-72 max-w-full">
      <TagsInput label="Labels" value={tags} onChange={setTags} placeholder="Add a label" className="w-full" />
    </div>
  )
}
