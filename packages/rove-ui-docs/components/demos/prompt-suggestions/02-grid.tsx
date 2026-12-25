import { PromptSuggestions } from "@sma1lboy/rove-ui/ai/prompt-suggestions.tsx"

const ITEMS = [
  { id: "bug", text: "Fix a bug", note: "Paste the error and the agent finds where it starts.", icon: "hammer" },
  {
    id: "feature",
    text: "Build a feature",
    note: "Say what it should do, it plans the steps first.",
    icon: "sparkles",
  },
  { id: "review", text: "Review a change", note: "It reads the diff and lists what could break.", icon: "eye" },
  { id: "learn", text: "Learn the code", note: "Ask how a part works and get a tour.", icon: "book" },
] as const

export default function PromptSuggestionsGrid() {
  return (
    <div className="w-full max-w-md">
      <PromptSuggestions layout="grid" label="Ways to start" items={ITEMS} onPick={() => {}} />
    </div>
  )
}
