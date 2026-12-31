import type { SlotDecision } from "@sma1lboy/rove-core/theme/package/index.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import {
  type KeyboardEvent,
  type ReactNode,
  Suspense,
  createContext,
  useContext,
  useState,
  useSyncExternalStore,
} from "react"
import { t, useLocale } from "../i18n/index.ts"
import { gateDraftKey } from "../inbox/inbox-peek.ts"
import { type AppModel, selectedRow } from "../model.ts"
import { getTranscriptView } from "../shell/open-actions.ts"
import { createStore, useStore } from "../store.ts"
import { TermComposer } from "../terminal/composer/term-composer.tsx"
import { getDraft, setDraft, subscribeDrafts } from "../terminal/composer/term-drafts.ts"
import type { TranscriptShow } from "../transcript/transcript-parts.tsx"
import { askLabel } from "../ui/chat/ask-label.ts"

export const hostModel = createStore<AppModel | null>(null)

export const SessionTerminal = createContext<ReactNode>(null)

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

function Terminal() {
  return useContext(SessionTerminal)
}

function Transcript(props: { taskId: string; show?: TranscriptShow }) {
  const model = useStore(hostModel)
  const payload = useStore(model?.tasks ?? NO_TASKS)
  const task = model ? selectedRow(payload, props.taskId) : undefined
  const TranscriptView = getTranscriptView()
  if (!model || !task || !TranscriptView) return null
  return (
    <Suspense fallback={null}>
      <TranscriptView model={model} task={task} active show={props.show} />
    </Suspense>
  )
}
const NO_TASKS = createStore(null)

function Decision({ decision, sendLabel }: { decision: SlotDecision; sendLabel?: string }) {
  useLocale()
  const [answered, setAnswered] = useState(false)
  const key = gateDraftKey(decision.id)
  const text = useSyncExternalStore(subscribeDrafts, () => getDraft(key))
  const answer = (value: { option: string } | { text: string }) => {
    setAnswered(true)
    void Promise.resolve<unknown>(decision.onAnswer(value)).then((sent) => sent === false && setAnswered(false))
  }
  return (
    <div className="flex flex-wrap items-center gap-2" data-tp-part="decision" data-answered={answered || undefined}>
      {decision.options.map((option) => (
        <Button
          tone={option.key === decision.recommended ? "primary" : "neutral"}
          key={option.key}
          data-tp-part="decision-option"
          data-recommended={option.key === decision.recommended || undefined}
          title={option.detail}
          disabled={answered}
          onClick={() => answer({ option: option.key })}
        >
          {askLabel(option.label).text}
        </Button>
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
            onChange={(e) => setDraft(key, e.target.value)}
          />
          <Button type="submit" data-tp-part="decision-option" disabled={answered || !text.trim()}>
            {sendLabel ?? t("inbox.gateAnswer")}
          </Button>
        </form>
      )}
    </div>
  )
}

export const HOST_CONTROLS = { Composer, SearchField, Terminal, Transcript, Decision } as const
