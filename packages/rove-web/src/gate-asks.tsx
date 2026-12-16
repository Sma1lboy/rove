import { useEffect, useRef, useState } from "react"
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
  const [last, setLast] = useState<string | null>(null)
  const [sending, setSending] = useState<GateRow | null>(null)
  const inFlight = useRef(false)
  const open = gates.filter((g) => !answered.has(g.id))
  const held = [...answered.values()].map((a) => a.gate)
  if (sending) held.push(sending)
  const gone = open.length || sending ? held.filter((gate) => !gates.some((g) => g.id === gate.id)) : []
  const steps = [...gates, ...new Map(gone.map((g) => [g.id, g])).values()].sort(raised)
  const from = steps.findIndex((g) => g.id === last)
  const next = [...steps.slice(from + 1), ...steps.slice(0, from + 1)].find((g) => !answered.has(g.id))
  const current = steps.find((g) => g.id === (at ?? sending?.id)) ?? next ?? steps[0]
  const done = open.length === 0 && !sending
  useEffect(() => {
    if (!done) return
    setAt(null)
    setLast(null)
    if ([...answered.keys()].some((id) => !gates.some((g) => g.id === id)))
      setAnswered(new Map([...answered].filter(([id]) => gates.some((g) => g.id === id))))
  }, [done, answered, gates])
  const answer = async (reply: GateAnswer): Promise<boolean> => {
    const gate = current
    if (!gate || inFlight.current || answered.has(gate.id)) return false
    inFlight.current = true
    setSending(gate)
    const ok = await answerGate(model, gate.id, reply)
    inFlight.current = false
    setSending(null)
    if (!ok) return false
    setAnswered((prev) => new Map(prev).set(gate.id, { ...reply, gate }))
    setLast(gate.id)
    setAt((viewing) => (viewing === null || viewing === gate.id ? null : viewing))
    return true
  }
  const slidFrom = at === null && !sending ? last : null
  return { steps, current, answered, answer, busy: sending !== null, done, slidFrom, go: setAt }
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
  const firstPress = useRef<{ gate: string; at: number } | null>(null)
  const gate = steps.current
  if (!gate) return null
  const done = steps.answered.get(gate.id)
  return (
    <>
      {done && "text" in done && <p className={BOT_ASK_CONTEXT}>✓ {done.text}</p>}
      <div className={className}>
        {gate.options.map((option, at) => {
          const chosen = !!done && "option" in done && done.option === option.key
          return (
            <Button
              key={option.key}
              title={option.detail}
              size={size}
              tone={chosen ? "primary" : undefined}
              aria-pressed={done ? chosen : undefined}
              disabled={steps.busy || (!!done && !chosen)}
              className="max-w-full text-left whitespace-normal wrap-anywhere"
              onClick={
                done
                  ? undefined
                  : (e) => {
                      const first = firstPress.current
                      if (e.detail > 1 && first?.gate === steps.slidFrom && first.at === at) return
                      firstPress.current = { gate: gate.id, at }
                      void steps.answer({ option: option.key })
                    }
              }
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

function GateCard({ steps }: { steps: GateSteps }) {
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

function GateAsk({ model, gates }: { model: AppModel; gates: readonly GateRow[] }) {
  return <GateCard steps={useGateSteps(model, gates)} />
}

export function GateAsks({ model, gates }: { model: AppModel; gates: readonly GateRow[] }) {
  return gateGroups(gates).map((group) => <GateAsk key={group[0]?.group ?? group[0]?.id} model={model} gates={group} />)
}

export function ComposerAsks({
  model,
  gates,
  className,
}: {
  model: AppModel
  gates: readonly GateRow[]
  className: string
}) {
  const steps = useGateSteps(model, gates)
  if (steps.done) return null
  return (
    <div className={className}>
      <GateCard steps={steps} />
    </div>
  )
}
