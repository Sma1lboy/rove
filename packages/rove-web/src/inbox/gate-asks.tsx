import { type BotLook, botLook } from "@sma1lboy/rove-core/bots/look.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { GATE_STACK } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { Arrive } from "@sma1lboy/rove-ui/motion.tsx"
import { Tabs } from "@sma1lboy/rove-ui/tabs.tsx"
import { type ReactNode, type Ref, useEffect, useLayoutEffect, useRef, useState } from "react"
import type { GateRow } from "rove-bridge/protocol"
import { BotAvatar } from "../bot-avatar.tsx"
import { BotLookPicker, LookSheet } from "../bots/bot-look.tsx"
import { t } from "../i18n/index.ts"
import { overlayOpen, plainEscape } from "../keys/esc-interrupt.ts"
import type { AppModel } from "../model.ts"
import { useNarrow } from "../shell/layout.ts"
import { MarkdownView } from "../transcript/markdown-view.tsx"
import { askLabel } from "../ui/chat/ask-label.ts"
import {
  ASK_OPTIONS,
  ASK_OPTIONS_CAP,
  ASK_OPTION_DETAIL,
  ASK_OPTION_DOT,
  ASK_OPTION_END,
  ASK_OPTION_LEAD,
  ASK_OPTION_PICKED,
  ASK_OPTION_TEXT,
  BOT_ASK,
  BOT_ASK_ANSWERED,
  BOT_ASK_CONTEXT,
  BOT_ASK_FACE,
  BOT_ASK_HEAD,
  BOT_ASK_LOOK,
  BOT_ASK_SKIP,
  BOT_ASK_TABS,
  BOT_ASK_TITLE,
  BOT_AVATAR_START,
  askOptionClass,
} from "../ui/chat/bot.ts"
import { halfRowCut } from "../ui/chat/half-row.ts"
import { PEEK_QUESTION } from "../ui/pages/inbox-peek.ts"
import { skipGates, useUnskipped } from "./gates/gate-skip.ts"
import { SHOW_PICK_MS, answerGate } from "./inbox-peek.ts"
import { OwedAnswer, pickedText } from "./owed-answer.tsx"

type GateAnswer = { readonly option: string } | { readonly text: string }

function shownLook(gate: GateRow | undefined): BotLook | undefined {
  try {
    return gate?.look && botLook(gate.look)
  } catch {
    return undefined
  }
}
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

export function useGateSteps(model: AppModel, given: readonly GateRow[], onAnswered?: () => void) {
  const gates = useUnskipped(given)
  const [answered, setAnswered] = useState<ReadonlyMap<string, Answered>>(new Map())
  const [at, setAt] = useState<string | null>(null)
  const [last, setLast] = useState<string | null>(null)
  const [sending, setSending] = useState<GateRow | null>(null)
  const [picked, setPicked] = useState<Readonly<Record<string, BotLook>>>({})
  const [chosen, setChosen] = useState<{ gate: string; key: string } | null>(null)
  const inFlight = useRef(false)
  const open = gates.filter((g) => !answered.has(g.id))
  const held = [...answered.values()].map((a) => a.gate)
  if (sending) held.push(sending)
  const gone = open.length || sending || chosen ? held.filter((gate) => !gates.some((g) => g.id === gate.id)) : []
  const steps = [...gates, ...new Map(gone.map((g) => [g.id, g])).values()].sort(raised)
  const from = steps.findIndex((g) => g.id === last)
  const next = [...steps.slice(from + 1), ...steps.slice(0, from + 1)].find((g) => !answered.has(g.id))
  const current = steps.find((g) => g.id === (at ?? sending?.id)) ?? next ?? steps[0]
  const done = open.length === 0 && !sending && !chosen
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
    const shows = "option" in reply
    if (shows) setChosen({ gate: gate.id, key: reply.option })
    const ok = await answerGate(model, gate.id, { ...reply, ...(picked[gate.id] ? { look: picked[gate.id] } : {}) })
    inFlight.current = false
    setSending(null)
    if (!ok) {
      setChosen(null)
      return false
    }
    setAnswered((prev) => new Map(prev).set(gate.id, { ...reply, gate }))
    setLast(gate.id)
    onAnswered?.()
    const moveOn = () => {
      setChosen(null)
      setAt((viewing) => (viewing === null || viewing === gate.id ? null : viewing))
    }
    if (shows) {
      setAt((viewing) => viewing ?? gate.id)
      window.setTimeout(moveOn, SHOW_PICK_MS)
    } else moveOn()
    return true
  }
  const skips = current?.held || sending || chosen ? [] : open.filter((g) => !g.held).map((g) => g.id)
  const slidFrom = at === null && !sending ? last : null
  return {
    steps,
    current,
    answered,
    answer,
    busy: sending !== null,
    chosen: chosen && chosen.gate === current?.id ? chosen.key : null,
    done,
    slidFrom,
    skip: skips.length > 0 ? () => void skipGates(model, skips) : undefined,
    go: setAt,
    look: (current && picked[current.id]) ?? shownLook(current),
    setLook: (look: BotLook) => current && setPicked((prev) => ({ ...prev, [current.id]: look })),
  }
}

export type GateSteps = ReturnType<typeof useGateSteps>

function GateStepTabs({ steps }: { steps: GateSteps }) {
  const row = useRef<HTMLDivElement>(null)
  const current = steps.current?.id
  useLayoutEffect(() => {
    const list = row.current?.querySelector<HTMLElement>("[role=tablist]")
    const tab = current ? list?.querySelector<HTMLElement>("[aria-selected=true]") : null
    if (!list || !tab) return
    const past = tab.offsetLeft + tab.offsetWidth - list.clientWidth
    list.scrollLeft = Math.min(tab.offsetLeft, Math.max(list.scrollLeft, past))
  }, [current])
  if (steps.steps.length < 2 || !steps.current) return null
  return (
    <div ref={row} className="min-w-0">
      <Tabs
        boxed
        className={BOT_ASK_TABS}
        tabs={steps.steps.map((gate, i) => ({
          id: gate.id,
          label: steps.answered.has(gate.id) ? `✓ ${i + 1}` : String(i + 1),
        }))}
        value={steps.current.id}
        onChange={steps.go}
      />
    </div>
  )
}

export function GateHead({ steps, className }: { steps: GateSteps; className: string }) {
  if (!steps.current) return null
  return (
    <div className={BOT_ASK_TITLE}>
      <GateStepTabs steps={steps} />
      <div className={BOT_ASK_HEAD}>
        <p className={`${className} min-w-0 flex-1`}>{steps.current.question}</p>
        {steps.skip && (
          <Button
            variant="icon"
            className={BOT_ASK_SKIP}
            title={t("transcript.skipQuestion")}
            aria-label={t("transcript.skipQuestion")}
            data-ask-skip=""
            onClick={steps.skip}
          >
            <Mark is="x" />
          </Button>
        )}
      </div>
    </div>
  )
}

export function GateFace({ steps }: { steps: GateSteps }) {
  const [open, setOpen] = useState<string | null>(null)
  const narrow = useNarrow()
  const { current, look } = steps
  if (!current || !look) return null
  const editing = open === current.id && !steps.busy && !steps.answered.has(current.id)
  const sheet = narrow && editing
  return (
    <>
      <div className={BOT_ASK_FACE}>
        <BotAvatar task={{ repo: "" }} className={BOT_AVATAR_START} face={{ images: {}, look }} />
        {!steps.answered.has(current.id) && (
          <Button
            variant="link"
            aria-disabled={steps.busy || undefined}
            aria-expanded={editing}
            aria-haspopup={narrow ? "dialog" : undefined}
            onClick={() => {
              if (!steps.busy) setOpen(editing ? null : current.id)
            }}
          >
            {t("bots.faceEdit")}
          </Button>
        )}
      </div>
      {sheet && <LookSheet look={look} onChange={steps.setLook} onClose={() => setOpen(null)} />}
      {editing && !sheet && (
        <div className={BOT_ASK_LOOK}>
          <BotLookPicker look={look} onChange={steps.setLook} />
        </div>
      )}
    </>
  )
}

const markHidden = (el: HTMLElement): void => {
  el.style.setProperty("--above", `${Math.max(0, el.scrollTop)}px`)
  el.style.setProperty("--below", `${Math.max(0, el.scrollHeight - el.clientHeight - el.scrollTop)}px`)
}

function AskOptions({ children }: { children: ReactNode }) {
  const list = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = list.current
    if (!el) return
    const fit = () => {
      const top = el.scrollTop
      el.style.maxHeight = ""
      const rows = [...el.children].filter((row) => row instanceof HTMLElement)
      const cut = halfRowCut(
        rows.map((row) => ({ top: row.offsetTop - (rows[0]?.offsetTop ?? 0), height: row.offsetHeight })),
        el.clientHeight,
      )
      if (cut !== null && el.scrollHeight > el.clientHeight) el.style.maxHeight = `${cut}px`
      el.scrollTop = top
      markHidden(el)
    }
    const later = () => requestAnimationFrame(fit)
    const sizes = new ResizeObserver(fit)
    for (const row of el.children) sizes.observe(row)
    window.visualViewport?.addEventListener("resize", later)
    fit()
    return () => {
      sizes.disconnect()
      window.visualViewport?.removeEventListener("resize", later)
    }
  }, [])
  return (
    <div ref={list} className={ASK_OPTIONS} data-ask-options="" onScroll={(e) => markHidden(e.currentTarget)}>
      {children}
    </div>
  )
}

export function GateChoices({ steps }: { steps: GateSteps }) {
  const firstPress = useRef<{ gate: string; at: number } | null>(null)
  const gate = steps.current
  if (!gate) return null
  const done = steps.answered.get(gate.id)
  if (done && steps.chosen === null) {
    return (
      <output className={BOT_ASK_ANSWERED}>
        <Mark is="check" className="text-success" />
        <span>{t("inbox.gateAnswered", { answer: pickedText(gate, done) })}</span>
      </output>
    )
  }
  return (
    <AskOptions key={gate.id}>
      {gate.options.map((option, at) => {
        const { text, best } = askLabel(option.label, option.key === gate.recommended)
        return (
          <Button
            key={option.key}
            variant="row"
            aria-label={option.label}
            aria-description={option.detail}
            aria-busy={option.key === steps.chosen || undefined}
            aria-disabled={steps.busy || (steps.chosen !== null && option.key !== steps.chosen) || undefined}
            data-ask-option={best ? "best" : ""}
            className={askOptionClass(option.key === steps.chosen)}
            onClick={(e) => {
              if (steps.busy || steps.chosen !== null) return
              const first = firstPress.current
              if (e.detail > 1 && first?.gate === steps.slidFrom && first.at === at) return
              firstPress.current = { gate: gate.id, at }
              void steps.answer({ option: option.key })
            }}
          >
            <span data-align-skip="a star sits in the middle of the marks' column" className={ASK_OPTION_LEAD}>
              {option.key === steps.chosen ? (
                <Mark is="check" className="text-success" />
              ) : best ? (
                <Mark is="star" className="text-primary" />
              ) : (
                <span className={ASK_OPTION_DOT} />
              )}
            </span>
            <span className={ASK_OPTION_TEXT}>
              <span className={best ? "font-semibold" : undefined}>{text}</span>
              {option.detail && <span className={ASK_OPTION_DETAIL}>{option.detail}</span>}
            </span>
            <span className={ASK_OPTION_END}>
              <Chevron right className={option.key === steps.chosen ? "invisible" : ""} />
            </span>
            {option.key === steps.chosen && <span className={ASK_OPTION_PICKED}>{t("inbox.gateSelected")}</span>}
          </Button>
        )
      })}
    </AskOptions>
  )
}

const ONLY_LINKS = /^(?:\[[^\]\n]+\]\(rove:\/\/[^)\s]+\)\n?)+$/

export function GateContext({ text, className }: { text?: string; className: string }) {
  if (!text) return null
  return <div className={className}>{ONLY_LINKS.test(text) ? <MarkdownView source={text} /> : text}</div>
}

function GateCard({ steps }: { steps: GateSteps }) {
  const gate = steps.current
  if (!gate) return null
  return (
    <div
      className={BOT_ASK}
      data-tp-part="gate-ask"
      data-keep-clear=""
      onKeyDown={(e) => {
        if (!steps.skip || !plainEscape(e.nativeEvent) || overlayOpen()) return
        e.preventDefault()
        steps.skip()
      }}
    >
      <GateHead steps={steps} className={`${PEEK_QUESTION} leading-body`} />
      <GateContext text={gate.context} className={BOT_ASK_CONTEXT} />
      <GateFace steps={steps} />
      <GateChoices steps={steps} />
    </div>
  )
}

function GateAsk({
  model,
  gates,
  onAnswered,
}: {
  model: AppModel
  gates: readonly GateRow[]
  onAnswered?: () => void
}) {
  const steps = useGateSteps(model, gates, onAnswered)
  const settled = useRef(false)
  settled.current = steps.done
  if (steps.done) return null
  return (
    <Arrive fresh={false} plain leave={() => settled.current}>
      <GateCard steps={steps} />
    </Arrive>
  )
}

const NONE: readonly GateRow[] = []

export function GateAsks({
  model,
  gates,
  onAnswered,
}: {
  model: AppModel
  gates: readonly GateRow[]
  onAnswered?: () => void
}) {
  const seen = useRef(new Set<string>())
  const groups = new Map(gateGroups(gates).map((group) => [group[0]?.group ?? group[0]?.id ?? "", group]))
  for (const key of groups.keys()) seen.current.add(key)
  return [...seen.current].map((key) => (
    <GateAsk key={key} model={model} gates={groups.get(key) ?? NONE} onAnswered={onAnswered} />
  ))
}

export function AskStack(props: {
  model: AppModel
  taskId: string
  gates: readonly GateRow[]
  chat: boolean
  together: boolean
  stack?: Ref<HTMLDivElement>
  onAnswered?: () => void
}) {
  const { model, chat } = props
  const mine = props.gates.filter((gate) => gate.taskId === props.taskId)
  const open = chat ? mine.filter((gate) => gate.status === "open") : NONE
  return (
    <div ref={props.stack} className={`${GATE_STACK} ${ASK_OPTIONS_CAP} empty:hidden`}>
      {mine
        .filter((gate) => gate.status === "answered")
        .map((gate) => (
          <OwedAnswer key={gate.id} model={model} gate={gate} />
        ))}
      {props.together ? (
        <GateAsk model={model} gates={open} onAnswered={props.onAnswered} />
      ) : (
        <GateAsks model={model} gates={open} onAnswered={props.onAnswered} />
      )}
    </div>
  )
}
