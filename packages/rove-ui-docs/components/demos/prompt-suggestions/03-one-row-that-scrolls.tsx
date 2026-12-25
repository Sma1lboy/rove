import { PromptSuggestions } from "@sma1lboy/rove-ui/ai/prompt-suggestions.tsx"
import { useState } from "react"

const ITEMS = [
  { id: "tests", text: "Run the tests again", icon: "refresh" },
  { id: "pr", text: "Open a pull request", icon: "git-pull-request" },
  { id: "explain", text: "Explain what changed", icon: "book" },
  { id: "undo", text: "Undo the last change", icon: "undo" },
  { id: "more", text: "Look for the same bug elsewhere", icon: "search" },
] as const

export default function PromptSuggestionsOneRow() {
  const [picked, setPicked] = useState("Swipe or scroll sideways for more.")
  return (
    <div className="flex w-full max-w-sm flex-col gap-3 px-4">
      <PromptSuggestions items={ITEMS} scroll onPick={(item) => setPicked(item.text)} />
      <p className="m-0 text-meta text-subtle-foreground">{picked}</p>
    </div>
  )
}
