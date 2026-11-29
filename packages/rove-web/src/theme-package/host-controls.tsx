/**
 * The controls a theme package gets from Rove instead of building: the session composer, the search field,
 * the terminal, the transcript and a decision's answers. A package lays them out and restyles them through
 * their `data-tp-part` marks; what they do (paste and attach, IME, history, sending, answering) stays Rove's.
 */

import type { SlotDecision } from "@sma1lboy/rove-core/theme/package/index.ts"
import { type KeyboardEvent, type ReactNode, createContext, useContext, useState } from "react"
import { t, useLocale } from "../i18n/index.ts"
import { type AppModel, selectedRow } from "../model.ts"
import { createStore, useStore } from "../store.ts"
import { TermComposer } from "../term-composer.tsx"
import type { TranscriptShow } from "../transcript-parts.tsx"
import { TranscriptView } from "../transcript-view.tsx"
import { INPUT } from "../ui/text.ts"

/** The app's model, set once the page has one: the controls read sessions and send through it. */
export const hostModel = createStore<AppModel | null>(null)

/** The terminal of the session a `session.body` component is drawn for. */
export const SessionTerminal = createContext<ReactNode>(null)

/**
 * Rove's own message box for a session: paste or drop a picture to attach it, snippets, dictation, IME-safe
 * Enter, a draft kept per tab. `sendLabel` adds a Send button.
 */
function Composer(props: { taskId: string; placeholder?: string; sendLabel?: string }) {
  const model = useStore(hostModel)
  const tabs = useStore(model?.tabs ?? NO_TABS)
  if (!model) return null
  const tabId = model.engineTarget(props.taskId).tabId ?? tabs[props.taskId]?.find((tab) => tab.kind === "engine")?.id
  if (!tabId) return null
  return (
    <TermComposer
      model={model}
      taskId={props.taskId}
      tabId={tabId}
      inPackage={{ placeholder: props.placeholder, sendLabel: props.sendLabel }}
    />
  )
}
const NO_TABS = createStore<Readonly<Record<string, never>>>({})

/** A one-line search field. Escape clears it; Enter while an IME composes is left to the IME. */
function SearchField(props: {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  label?: string
}) {
  useLocale()
  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Escape" || props.value === "") return
    e.stopPropagation()
    props.onChange("")
  }
  const label = props.label ?? props.placeholder ?? t("rail.searchPlaceholder")
  return (
    <input
      className={INPUT}
      data-tp-part="search"
      type="text"
      value={props.value}
      placeholder={props.placeholder ?? t("rail.searchPlaceholder")}
      aria-label={label}
      spellCheck={false}
      autoComplete="off"
      autoCapitalize="off"
      enterKeyHint="search"
      onChange={(e) => props.onChange(e.target.value)}
      onKeyDown={keys}
    />
  )
}

/** The session's terminal. Only inside a `session.body` component, where it is that slot's `defaultNode`. */
function Terminal() {
  return useContext(SessionTerminal)
}

/**
 * A session's conversation as Rove draws it: messages, tool calls that open to their whole argument, harness
 * notices as one line, older pages on scroll, live updates. `show` adds reasoning, output, durations and edits;
 * `bar` adds the find box and Export.
 */
function Transcript(props: { taskId: string; show?: TranscriptShow; bar?: boolean }) {
  const model = useStore(hostModel)
  const payload = useStore(model?.tasks ?? NO_TASKS)
  const task = model ? selectedRow(payload, props.taskId) : undefined
  if (!model || !task) return null
  return <TranscriptView model={model} task={task} active show={props.show} bar={props.bar ?? false} />
}
const NO_TASKS = createStore(null)

/** A decision's answers: one button per option, or a text field when it has none. Answering once disables it. */
function Decision({ decision, sendLabel }: { decision: SlotDecision; sendLabel?: string }) {
  useLocale()
  const [answered, setAnswered] = useState(false)
  const [text, setText] = useState("")
  const answer = (value: { option: string } | { text: string }) => {
    setAnswered(true)
    decision.onAnswer(value)
  }
  return (
    <div className="flex flex-wrap items-center gap-2" data-tp-part="decision" data-answered={answered || undefined}>
      {decision.options.map((option) => (
        <button
          type="button"
          key={option.key}
          className="rounded-sm border-hairline border-line px-2.5 py-1 font-sans text-body text-ink hover:bg-hover disabled:opacity-50 data-recommended:border-accent data-recommended:font-semibold"
          data-tp-part="decision-option"
          data-recommended={option.key === decision.recommended || undefined}
          title={option.detail}
          disabled={answered}
          onClick={() => answer({ option: option.key })}
        >
          {option.label}
        </button>
      ))}
      {decision.options.length === 0 && (
        <form
          className="flex min-w-0 flex-1 items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (text.trim()) answer({ text: text.trim() })
          }}
        >
          <input
            className={INPUT}
            data-tp-part="decision-input"
            value={text}
            disabled={answered}
            aria-label={decision.question}
            onChange={(e) => setText(e.target.value)}
          />
          <button
            type="submit"
            className="flex-none rounded-sm border-hairline border-line px-2.5 py-1 font-sans text-body text-ink disabled:opacity-50"
            data-tp-part="decision-option"
            disabled={answered || !text.trim()}
          >
            {sendLabel ?? t("inbox.gateAnswer")}
          </button>
        </form>
      )}
    </div>
  )
}

export const HOST_CONTROLS = { Composer, SearchField, Terminal, Transcript, Decision } as const
