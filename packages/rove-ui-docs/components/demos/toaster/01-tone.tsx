import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { type ToastTone, Toaster, showToast } from "@sma1lboy/rove-ui/toaster.tsx"

const TEXT: Record<ToastTone, string> = {
  info: "Session moved to a new worktree",
  success: "Pull request merged",
  warning: "Branch is 12 commits behind",
  error: "Push rejected",
  question: "Delete the worktree too?",
}

export default function ToasterTone() {
  return (
    <>
      {(Object.keys(TEXT) as ToastTone[]).map((tone) => (
        <Button key={tone} onClick={() => showToast({ id: `${tone}-${Date.now()}`, tone, text: TEXT[tone] })}>
          {tone}
        </Button>
      ))}
      <Toaster />
    </>
  )
}
