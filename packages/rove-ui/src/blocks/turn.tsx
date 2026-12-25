import { Approval } from "../ai/approval"
import { AI_NESTED } from "../ai/copy-button"
import { DiffView } from "../ai/diff-view"
import { Markdown } from "../ai/markdown"
import { Plan } from "../ai/plan"
import { Reasoning } from "../ai/reasoning"
import { TerminalOutput } from "../ai/terminal-output"
import { ToolCall } from "../ai/tool-call"
import type { LiveStep } from "./playback"

const secs = (ms: number): string => `${(ms / 1000).toFixed(1)}s`

export function TurnSteps({
  steps,
  onAnswer,
}: {
  steps: readonly LiveStep[]
  onAnswer?: (id: number, answer: "allowed" | "denied") => void
}) {
  const toolsAfter = (id: number) => steps.filter((s) => s.id > id && s.kind === "tool").length
  return (
    <div className={`flex min-w-0 flex-col gap-3 ${AI_NESTED}`}>
      {steps.map((step) => {
        const running = step.state === "running"
        switch (step.kind) {
          case "text":
            return (
              <Markdown key={step.id} streaming={running && step.shown < step.text.length}>
                {step.text.slice(0, step.shown)}
              </Markdown>
            )
          case "reasoning":
            return (
              <Reasoning
                key={step.id}
                streaming={running}
                since={running ? step.since : undefined}
                seconds={running ? undefined : Math.max(1, Math.round(step.took / 1000))}
              >
                {step.text.slice(0, step.shown)}
              </Reasoning>
            )
          case "tool":
            return (
              <ToolCall
                key={step.id}
                className="-my-1.5"
                name={step.name}
                summary={step.summary}
                state={running ? "running" : step.error ? "failed" : "ok"}
                since={running ? step.since : undefined}
                duration={running ? undefined : secs(step.took || step.ms)}
                input={step.input}
                output={running ? undefined : step.output}
                error={running ? undefined : step.error}
              />
            )
          case "plan": {
            const done = Math.min(step.items.length, toolsAfter(step.id))
            const finished = steps.some((s) => s.id > step.id && s.kind === "text" && s.state === "done")
            return (
              <Plan
                key={step.id}
                title={step.title}
                items={step.items.map((text, i) => ({
                  id: String(i),
                  text,
                  state: finished || i < done ? "done" : i === done ? "doing" : "todo",
                }))}
              />
            )
          }
          case "approval":
            return (
              <Approval
                key={step.id}
                title={step.title}
                tool={step.tool}
                detail={step.detail}
                state={step.answer ?? "asking"}
                onAllow={() => onAnswer?.(step.id, "allowed")}
                onDeny={() => onAnswer?.(step.id, "denied")}
              />
            )
          case "diff":
            return (
              <DiffView
                key={step.id}
                filename={step.filename}
                language={step.language}
                before={step.before}
                after={step.after}
              />
            )
          case "terminal":
            return (
              <TerminalOutput
                key={step.id}
                command={step.command}
                output={step.output.slice(0, step.shown)}
                running={running}
                since={running ? step.since : undefined}
                exitCode={running ? undefined : step.exitCode}
              />
            )
        }
      })}
    </div>
  )
}
