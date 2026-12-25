import { Question } from "@sma1lboy/rove-ui/ai/question.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useState } from "react"

const OPTIONS = [
  { id: "last", label: "The last line", note: "Simple, and what most shops do." },
  { id: "largest", label: "The line with the largest amount", note: "The extra cent is least visible there." },
  { id: "first", label: "The first line" },
]

export default function QuestionDemo() {
  const [answer, setAnswer] = useState<string>()
  return (
    <div className="flex w-full max-w-md flex-col gap-3 rounded-panel bg-canvas p-4">
      <Question
        title="Which line should get the leftover cent?"
        detail="Press 1 to 3, or type your own answer."
        options={OPTIONS}
        answer={answer}
        onAnswer={(next) => setAnswer(next.text)}
      />
      {answer !== undefined && (
        <Button size="sm" className="self-start" onClick={() => setAnswer(undefined)}>
          Ask again
        </Button>
      )}
    </div>
  )
}
