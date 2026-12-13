import { useState } from "react"
import type { GateRow } from "rove-bridge/protocol"
import { answerGate } from "./inbox-peek.ts"
import type { AppModel } from "./model.ts"
import { BOT_ASK, BOT_ASK_CHOICES, BOT_ASK_CONTEXT } from "./ui/bot.ts"
import { Button, type ButtonSize } from "./ui/button.tsx"
import { Mark } from "./ui/glyph.tsx"
import { PEEK_QUESTION } from "./ui/inbox-peek.ts"
import { Tabs } from "./ui/tabs.tsx"

type GateAnswer = { readonly option: string } | { readonly text: string }
type Answered = GateAnswer & { readonly gate: GateRow }

const raised = (a: GateRow, b: GateRow): number =>
  a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id, undefined, { numeric: true })

export function gateGroups(gates: readonly GateRow[]): GateRow[][] {
  const groups = new Map<string, GateRow[]>()
  for (const gate of gates) {
    const key = gate.group ?? gate.id
    groups.set(key, [...(groups.get(key) ?? []), gate])
  }
  return [...groups.values()]
}

export function useGateSteps(model: AppModel, gates: readonly GateRow[]) {
  const [answered, setAnswered] = useState<ReadonlyMap<string, Answered>>(new Map())
  const [at, setAt] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const gone = [...answered.values()].map((a) => a.gate).filter((gate) => !gates.some((g) => g.id === gate.id))
  const steps = [...gates, ...gone].sort(raised)
  const current = steps.find((g) => g.id === at) ?? steps.find((g) => !answered.has(g.id)) ?? steps[0]
  const answer = async (reply: GateAnswer): Promise<boolean> => {
    if (!current || busy || answered.has(current.id)) return false
    setBusy(true)
    const ok = await answerGate(model, current.id, reply)
    setBusy(false)
    if (!ok) return false
    const next = new Map(answered).set(current.id, { ...reply, gate: current })
    setAnswered(next)
    const from = steps.indexOf(current)
    const after = [...steps.slice(from + 1), ...steps.slice(0, from)].find((g) => !next.has(g.id))
    setAt(after?.id ?? current.id)
    return true
  }
  return { steps, current, answered, answer, busy, go: setAt }
}

export type GateSteps = ReturnType<typeof useGateSteps>

export function GateStepTabs({ steps }: { steps: GateSteps }) {
  if (steps.steps.length < 2 || !steps.current) return null
  return (
    <Tabs
      boxed
      className="flex-wrap"
      tabs={steps.steps.map((gate, i) => ({
        id: gate.id,
        label: steps.answered.has(gate.id) ? `✓ ${i + 1}` : String(i + 1),
      }))}
      value={steps.current.id}
      onChange={steps.go}
    />
  )
}

export function GateChoices({
  steps,
  className,
  size,
}: {
  steps: GateSteps
  className: string
  size?: ButtonSize
}) {
  const gate = steps.current
  if (!gate) return null
  const done = steps.answered.get(gate.id)
  return (
    <>
      {done && "text" in done && <p className={BOT_ASK_CONTEXT}>✓ {done.text}</p>}
      <div className={className}>
        {gate.options.map((option) => {
          const chosen = !!done && "option" in done && done.option === option.key
          return (
            <Button
              key={option.key}
              title={option.detail}
              size={size}
              tone={chosen ? "primary" : undefined}
              aria-pressed={done ? chosen : undefined}
              disabled={steps.busy || (!!done && !chosen)}
              className="whitespace-nowrap"
              onClick={done ? undefined : () => void steps.answer({ option: option.key })}
            >
              {option.key === gate.recommended && <Mark is="star" className="mr-1" />}
              {option.label}
            </Button>
          )
        })}
      </div>
    </>
  )
}

function GateAsk({ model, gates }: { model: AppModel; gates: readonly GateRow[] }) {
  const steps = useGateSteps(model, gates)
  const gate = steps.current
  if (!gate) return null
  return (
    <div className={BOT_ASK} data-tp-part="gate-ask">
      <GateStepTabs steps={steps} />
      <p className={PEEK_QUESTION}>{gate.question}</p>
      {gate.context && <p className={BOT_ASK_CONTEXT}>{gate.context}</p>}
      <GateChoices steps={steps} className={BOT_ASK_CHOICES} size="lg" />
    </div>
  )
}

export function GateAsks({ model, gates }: { model: AppModel; gates: readonly GateRow[] }) {
  return gateGroups(gates).map((group) => <GateAsk key={group[0]?.group ?? group[0]?.id} model={model} gates={group} />)
}
