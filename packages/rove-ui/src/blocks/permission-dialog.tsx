import { type ReactNode, useState } from "react"
import { AI_BLOCK, AI_NESTED, AI_TINT } from "../ai/copy-button"
import { Button } from "../button"
import { DialogShell } from "../dialog"
import { Icon } from "../icon"
import { Segmented } from "../segmented"

export type PermissionAnswer = "once" | "session" | "always" | "deny"

const SCOPES = [
  { value: "once", label: "Once" },
  { value: "session", label: "This session" },
  { value: "always", label: "Always" },
] as const

export function PermissionDialog({
  agent = "Rove",
  tool = "Bash",
  command,
  reason,
  where,
  risk = "low",
  remember = true,
  onAnswer,
  onClose,
}: {
  agent?: string
  tool?: string
  command: ReactNode
  reason?: ReactNode
  where?: string
  risk?: "low" | "high"
  remember?: boolean
  onAnswer: (answer: PermissionAnswer) => void
  onClose: () => void
}) {
  const [scope, setScope] = useState<"once" | "session" | "always">("once")
  const high = risk === "high"
  return (
    <DialogShell title={`${agent} wants to run a command`} onClose={onClose}>
      <div className={`flex min-w-0 flex-col gap-4 ${AI_NESTED}`}>
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex min-w-0 items-center gap-2 font-sans text-meta text-subtle-foreground">
            <Icon name="terminal" />
            <span className="font-medium text-muted-foreground">{tool}</span>
            {where && (
              <span className="min-w-0 truncate font-mono" data-tip={where} data-tip-cut="">
                {where}
              </span>
            )}
          </div>
          <pre
            className={`${AI_BLOCK} m-0 max-h-40 overflow-auto scrollbar-quiet px-4 py-3 font-mono text-meta leading-[1.6] wrap-anywhere whitespace-pre-wrap text-foreground`}
          >
            {command}
          </pre>
          {reason && <p className="m-0 font-sans text-body leading-[1.5] text-muted-foreground">{reason}</p>}
          {high && (
            <p className={`m-0 flex items-start gap-2 font-sans text-body leading-[1.5] ${AI_TINT.danger}`}>
              <Icon name="alert-triangle" className="mt-0.5" />
              This can change or delete things outside the project.
            </p>
          )}
        </div>
        {remember && !high && (
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <span className="font-sans text-body text-muted-foreground">Allow it</span>
            <Segmented label="How long to allow it" value={scope} picks={SCOPES} onPick={setScope} />
          </div>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button size="lg" onClick={() => onAnswer("deny")}>
            Deny
          </Button>
          <Button
            size="lg"
            tone={high ? "danger" : "primary"}
            autoFocus
            onClick={() => onAnswer(high ? "once" : scope)}
          >
            Allow
          </Button>
        </div>
      </div>
    </DialogShell>
  )
}
