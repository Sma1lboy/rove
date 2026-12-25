import { ToastPill } from "@sma1lboy/rove-ui/toaster.tsx"

export default function ToasterPill() {
  return (
    <div className="flex w-full max-w-sm flex-col items-start gap-3">
      <ToastPill item={{ id: "merged", tone: "success", text: "Pull request merged" }} onClose={() => {}} />
      <ToastPill
        item={{
          id: "rejected",
          tone: "error",
          text: "Push rejected: origin/main has 12 commits you do not have. Pull first, then push again.",
          action: { label: "Pull", run: () => {} },
        }}
        onClose={() => {}}
        onAction={() => {}}
      />
    </div>
  )
}
