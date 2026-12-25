import { PromptSuggestions } from "@sma1lboy/rove-ui/ai/prompt-suggestions.tsx"
import { useState } from "react"

const ITEMS = [
  { id: "explain", text: "Explain this repo", icon: "book" },
  { id: "tests", text: "Find the flaky test", icon: "search" },
  { id: "review", text: "Review my last commit", icon: "git-branch" },
  { id: "fix", text: "Fix the failing build", icon: "hammer" },
] as const

export default function PromptSuggestionsDemo() {
  const [picked, setPicked] = useState("Pick one to fill the prompt.")
  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <PromptSuggestions items={ITEMS} onPick={(item) => setPicked(item.text)} />
      <p className="m-0 text-meta text-subtle-foreground">{picked}</p>
    </div>
  )
}
