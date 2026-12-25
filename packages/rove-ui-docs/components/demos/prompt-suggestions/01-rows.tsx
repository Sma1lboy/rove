import { PromptSuggestions } from "@sma1lboy/rove-ui/ai/prompt-suggestions.tsx"

const ITEMS = [
  { id: "why", text: "Why does a partial refund lose a cent?", icon: "question-mark" },
  { id: "test", text: "Write a test that fails before the fix and passes after", icon: "checklist" },
  { id: "pr", text: "Open a pull request with what changed and why", icon: "git-pull-request" },
] as const

export default function PromptSuggestionsRows() {
  return (
    <div className="w-full max-w-md">
      <PromptSuggestions layout="rows" label="Follow-ups" items={ITEMS} onPick={() => {}} />
    </div>
  )
}
