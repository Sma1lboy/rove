import { Question } from "@sma1lboy/rove-ui/ai/question.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useState } from "react"

const OPTIONS = [
  { id: "unit", label: "Unit tests" },
  { id: "lint", label: "Lint" },
  { id: "types", label: "Type check" },
  { id: "e2e", label: "Browser tests", note: "Takes about four minutes." },
]

export default function QuestionPickSeveral() {
  const [answer, setAnswer] = useState<string>()
  return (
    <div className="flex w-full max-w-md flex-col gap-3 rounded-panel bg-canvas p-4">
      <Question
        title="What should I run before I open the pull request?"
        options={OPTIONS}
        multiple
        other={false}
        submitLabel="Run these"
        answer={answer}
        onAnswer={(next) => setAnswer(next.text)}
        onSkip={() => setAnswer("Nothing")}
      />
      {answer !== undefined && (
        <Button size="sm" className="self-start" onClick={() => setAnswer(undefined)}>
          Ask again
        </Button>
      )}
    </div>
  )
}
