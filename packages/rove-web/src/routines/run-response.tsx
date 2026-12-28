import type { AutomationRun } from "@sma1lboy/rove-core/automations/automation-run-core.ts"
import { MarkdownView } from "../transcript/markdown-view.tsx"
import { RT_RESPONSE_MD } from "../ui/pages/routines.ts"
import { responseText, writtenAsMarkdown } from "./routine-run-text.ts"

export function RunResponse({
  run,
  className,
}: { run: Pick<AutomationRun, "status" | "response">; className: string }) {
  const text = run.response?.text ?? ""
  return writtenAsMarkdown(run) ? (
    <div className={`${className} ${RT_RESPONSE_MD}`}>
      <MarkdownView source={text} />
    </div>
  ) : (
    <p className={`${className} whitespace-pre-wrap`}>{responseText(text)}</p>
  )
}
