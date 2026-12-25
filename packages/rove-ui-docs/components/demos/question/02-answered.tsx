import { Question } from "@sma1lboy/rove-ui/ai/question.tsx"

export default function QuestionAnswered() {
  return (
    <div className="w-full max-w-md">
      <Question
        title="Which line should get the leftover cent?"
        options={[{ id: "last", label: "The last line" }]}
        answer="The last line"
        onAnswer={() => {}}
      />
    </div>
  )
}
