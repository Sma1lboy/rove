import { ChatBar, QueueTray } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { chipTint } from "@sma1lboy/rove-ui/chip.tsx"
import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import { PRESS, SQUARE } from "@sma1lboy/rove-ui/glass.ts"
import { GROW, useGrow } from "@sma1lboy/rove-ui/grow.ts"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import {
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react"
import { useReturnField } from "../../lib/soft-return.ts"
import type { DictationFace } from "../../voice/dictation-button.tsx"
import { messageFrame } from "../controls/text.ts"
import { GUTTER } from "../review/link-badge.ts"
import { cardKey } from "./composer.ts"

const BAR_SIDE = "px-0.5"
const BAR = `relative z-5 hidden h-[calc(60px+2*var(--hairline))] items-end ${BAR_SIDE} py-2 touch:flex`
const BAR_JOINED =
  "narrow:has-[+.term-keys]:h-[calc(52px+2*var(--hairline))] narrow:has-[+.term-keys]:pb-0 narrow:has-[+.term-keys]:[&>div]:rounded-b-none"
const BAR_ALWAYS = `relative z-5 flex min-h-[calc(60px+2*var(--hairline))] items-end ${BAR_SIDE} py-2 wide:pb-1.5`
const WITH_QUEUE = "has-[[data-queue]_:is(li,p,output)]:h-auto!"
const QUEUE_ONLY =
  "has-[[data-queue]_:is(li,p,output)]:flex [@media(hover:hover),(pointer:fine)]:[&>div>:not([data-queue])]:hidden [@media(hover:hover),(pointer:fine)]:[&_[data-queue]]:-mb-0.5 [@media(hover:hover),(pointer:fine)]:[&_[data-queue]]:rounded-b-[inherit] [@media(hover:hover),(pointer:fine)]:[&_[data-queue]]:border-b-0"
const QUEUE =
  "-mx-0.5 -mt-0.5 hidden min-w-0 basis-[calc(100%+var(--spacing))] overflow-hidden rounded-t-[inherit] border-b-hairline border-border/70 bg-control py-1.5 has-[li,p,output]:block touch:py-1 [&_[data-session]]:bg-accent touch:[&_[data-session]>span:last-child]:max-w-28"
const CHIPS = "min-w-0 basis-full px-2 pt-2 pb-1"
const row = (faint: boolean): string =>
  `relative flex min-w-0 flex-1 flex-wrap items-end gap-0.5 rounded-[max(var(--radius-overlay),min(var(--radius-control),1.5rem))] p-0.5 ${messageFrame(faint)} has-[[data-recording]]:border-primary has-[[data-recording=on]]:bg-primary-soft has-[[data-recording=on]]:text-primary has-[[data-recording]]:*:text-inherit`
const FIELD_BOX = "flex min-h-11 min-w-0 flex-1 items-end has-[textarea:disabled]:opacity-60"
const FIELD_PAD = "py-[11px] pr-2 pl-1"
const FIELD_TEXT = "relative flex min-w-0 flex-1 font-sans text-display leading-[22px] [&:has(+button)>*]:pr-0"
const FIELD = `${GROW} ${FIELD_PAD} ${GUTTER} w-full resize-none bg-transparent text-transparent caret-foreground outline-none [border:0] placeholder:text-muted-foreground`
export const COMPOSER_LAYER = FIELD_PAD
const PRESS_WIDE =
  "transition-[scale,background-color,color] duration-120 active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-none"
export function DropHint({ label }: { label: string }) {
  return (
    <span className="pointer-events-none absolute -inset-px z-10 grid place-items-center rounded-[inherit] border-2 border-primary bg-[color-mix(in_srgb,var(--surface)_88%,transparent)] font-sans text-body text-primary motion-safe:animate-fade-in">
      {label}
    </span>
  )
}

const KEY = `flex size-11 shrink-0 cursor-pointer items-center justify-center ${SQUARE} touch-manipulation active:bg-[color-mix(in_srgb,var(--ink)_14%,transparent)] disabled:opacity-60 has-[:disabled]:opacity-60 ${PRESS}`
const send = (ready: boolean): string =>
  `flex size-11 shrink-0 items-center justify-center ${SQUARE} touch-manipulation transition-[scale,background-color,color] duration-120 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-none ${ready ? "bg-primary text-primary-foreground" : "bg-accent text-muted-foreground"}`

export const composerAttach = (on = false): string => `${KEY} ${on ? "text-primary" : "text-muted-foreground"}`
export const composerMic = (recording: boolean): string =>
  `${KEY} ${recording ? "text-primary" : "text-muted-foreground"}`

const HOLD = `relative z-6 flex h-11 min-w-0 flex-1 items-center gap-2 rounded-control px-4 font-sans touch-manipulation disabled:text-muted-foreground ${PRESS_WIDE}`

export const composerHold = (recording: boolean): string =>
  `${HOLD} ${recording ? chipTint("primary") : "bg-transparent text-muted-foreground"}`

export const composerHoldInBar = (recording: boolean): string =>
  `${HOLD} ${recording ? "text-primary" : "text-muted-foreground"}`

export function ClipGlyph() {
  return <Icon name="paperclip" size="md" narrow="lg" />
}

export function SendButton(props: { label: string; disabled: boolean }) {
  return (
    <button type="submit" className={send(!props.disabled)} title={props.label} disabled={props.disabled}>
      <span className="sr-only">{props.label}</span>
      <Icon name="arrow-up" size="md" narrow="lg" />
    </button>
  )
}

function useLinger<T>(value: T | null, ms: number): { shown: T | null; leaving: boolean } {
  const last = useRef(value)
  if (value !== null) last.current = value
  const absent = value === null
  const [gone, setGone] = useState(absent)
  useEffect(() => {
    if (!absent) return setGone(false)
    const timer = window.setTimeout(() => setGone(true), ms)
    return () => window.clearTimeout(timer)
  }, [absent, ms])
  return { shown: value ?? (gone ? null : last.current), leaving: absent && !gone }
}

export function words(text: string): string[] {
  if (typeof Intl.Segmenter !== "function") return text.split(/(\s+)/)
  return [...new Intl.Segmenter(undefined, { granularity: "word" }).segment(text)].map((part) => part.segment)
}

function Wave({ level, seconds, wide }: { level: number; seconds: number; wide?: boolean }) {
  const count = wide ? 120 : 80
  const bars = useRef<number[]>([])
  const seen = useRef(-1)
  if (seconds !== seen.current) {
    seen.current = seconds
    bars.current = [...bars.current, level].slice(-count)
  }
  const strip = [...Array(count - bars.current.length).fill(0), ...bars.current]
  return (
    <span
      className={`flex min-w-0 flex-1 items-center justify-end overflow-hidden ${wide ? "h-10 gap-[3px]" : "h-5.5 gap-[2.5px]"}`}
      aria-hidden="true"
    >
      {strip.map((value, i) => (
        <i
          // biome-ignore lint/suspicious/noArrayIndexKey: a bar is its position in the strip
          key={i}
          className={`block h-full flex-none rounded-full bg-current transition-transform duration-120 ease-linear motion-reduce:transition-none ${wide ? "w-[3px]" : "w-[2.5px]"}`}
          style={{ transform: `scaleY(${Math.max(wide ? 0.08 : 0.12, Math.min(1, value * 10))})` }}
        />
      ))}
    </span>
  )
}

interface Bubble {
  readonly text: string
  readonly waiting: boolean
  readonly level: number
  readonly seconds: number
}

const BUBBLE =
  "pointer-events-none absolute inset-x-0 bottom-full z-6 mb-2 flex min-h-17 origin-bottom items-center rounded-overlay border-hairline bg-popover px-4 py-3 text-left shadow-dialog transition-colors duration-120"
function HoldBubble({ bubble, leaving }: { bubble: Bubble; leaving: boolean }) {
  return (
    <span
      className={`${BUBBLE} ${leaving ? "motion-safe:animate-sink-out" : "motion-safe:animate-bubble-in"} border-border/60`}
    >
      {bubble.text ? (
        <span
          key="words"
          className={`flex max-h-[5.8em] min-w-0 flex-1 flex-col justify-end overflow-hidden font-sans text-display leading-[1.45] transition-colors duration-120 motion-safe:animate-fade-in ${bubble.waiting ? "text-muted-foreground" : "text-foreground"}`}
        >
          <span>
            {words(bubble.text).map((word, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a word is its place in the take; only new ones mount
              <span key={i} className="motion-safe:animate-fade-in">
                {word}
              </span>
            ))}
          </span>
        </span>
      ) : (
        <span key="wave" className="flex min-w-0 flex-1 text-primary">
          <Wave level={bubble.level} seconds={bubble.seconds} wide />
        </span>
      )}
    </span>
  )
}

const FACE = "flex min-w-0 flex-1 items-center gap-2 motion-safe:animate-fade-in"

export function HoldFace(props: { state: DictationFace; idle: string; working: string; bubble?: boolean }) {
  const { state } = props
  const recording = state.phase === "recording"
  const transcribing = state.phase === "transcribing"
  const held = recording && state.held
  const heard = useRef("")
  if (recording) heard.current = state.partial
  const live: Bubble | null =
    props.bubble && (held || ((recording || transcribing) && heard.current !== ""))
      ? {
          text: heard.current,
          waiting: !held,
          level: state.level,
          seconds: state.seconds,
        }
      : null
  const { shown, leaving } = useLinger(live, 140)
  const bubble = shown && <HoldBubble bubble={shown} leaving={leaving} />
  const wait = (
    <span key="working" className={`${FACE} justify-center gap-2 text-body`}>
      {props.working.replace(/…$/, "")}
      <Dots />
    </span>
  )
  if (transcribing) {
    return (
      <>
        {bubble}
        {wait}
      </>
    )
  }
  if (!recording) {
    return (
      <>
        {bubble}
        <span key="idle" className={`${FACE} justify-center gap-2 text-body`}>
          <span className="flex text-muted-foreground">
            <Icon name="microphone" size="md" narrow="lg" />
          </span>
          {props.idle}
        </span>
      </>
    )
  }
  return (
    <>
      {bubble}
      <span key="take" className={props.bubble ? `${FACE} justify-center` : FACE}>
        <span
          className="size-2 flex-none rounded-full bg-current"
          style={{ opacity: 0.3 + Math.min(1, state.level * 10) * 0.7 }}
        />
        <span className="flex-none font-mono text-body normal-nums">{state.time}</span>
        {!props.bubble &&
          (state.partial ? (
            <span className="flex min-w-0 flex-1 justify-end overflow-hidden whitespace-nowrap text-meta">
              {state.partial}
            </span>
          ) : (
            <Wave level={state.level} seconds={state.seconds} />
          ))}
      </span>
    </>
  )
}

export function MicFace({ state }: { state: DictationFace }) {
  if (state.phase === "recording") return <span className="font-mono text-meta normal-nums">{state.time}</span>
  if (state.phase === "transcribing") return <span className="font-mono text-meta">…</span>
  return <Icon name="microphone" size="md" narrow="lg" />
}

export function CardMicFace(props: { state: DictationFace; hold: boolean; idle: string; working: string }) {
  if (props.hold) return <HoldFace state={props.state} idle={props.idle} working={props.working} />
  if (props.state.phase === "recording") return <Icon name="check" size="md" narrow="lg" />
  if (props.state.phase === "transcribing") return <Dots />
  return <Icon name="microphone" size="md" narrow="lg" />
}

export function CardTake(props: { state: DictationFace; cancel: string; onCancel: () => void }) {
  if (props.state.phase !== "recording") return null
  return (
    <>
      <span className="flex w-28 flex-none text-muted-foreground">
        <Wave level={props.state.level} seconds={props.state.seconds} />
      </span>
      {!props.state.held && (
        <button type="button" className={cardKey()} title={props.cancel} onClick={props.onCancel}>
          <span className="sr-only">{props.cancel}</span>
          <Icon name="close" size="md" narrow="lg" />
        </button>
      )}
    </>
  )
}

export function TermComposerBar(props: {
  value: string
  placeholder: string
  busy: boolean
  attached?: ReactNode
  attach: ReactNode
  dictate?: ReactNode
  voice?: ReactNode
  onChange: (e: ChangeEvent<HTMLTextAreaElement>) => void
  onPaste: (e: ClipboardEvent<HTMLTextAreaElement>) => void
  onScroll?: (e: { currentTarget: HTMLTextAreaElement }) => void
  layer?: ReactNode
  onBlur?: (e: FocusEvent<HTMLTextAreaElement>) => void
  onFormFocus?: () => void
  onFormBlur?: (e: FocusEvent<HTMLFormElement>) => void
  onSelect?: (e: { currentTarget: HTMLTextAreaElement }) => void
  onFieldClick?: () => void
  onKeyDown?: (e: KeyboardEvent<HTMLTextAreaElement>) => void
  fieldRef?: RefObject<HTMLTextAreaElement | null>
  composerKey?: string
  drop?: { readonly [handler: string]: (e: DragEvent<HTMLDivElement>) => unknown }
  dropHint?: string
  onSend: () => void
  inPackage?: { readonly send?: ReactNode }
  always?: boolean
  faint?: boolean
  bar?: { readonly start?: ReactNode; readonly end: ReactNode }
  menu?: ReactNode
  queue?: ReactNode
}) {
  const grow = useReturnField(useGrow(props.value, props.fieldRef))
  const shown = props.inPackage !== undefined || props.always
  return (
    <form
      className={`${shown ? BAR_ALWAYS : props.voice ? BAR : `${BAR} ${BAR_JOINED}`} ${WITH_QUEUE}${shown ? "" : ` ${QUEUE_ONLY}`}`}
      data-composer={props.composerKey}
      data-voice={props.voice ? "" : undefined}
      data-tp-part="composer"
      onFocus={props.onFormFocus}
      onBlur={props.onFormBlur}
      onSubmit={(e) => {
        e.preventDefault()
        props.onSend()
      }}
    >
      <div className={row(props.faint === true)} data-tp-part="composer-row" data-keep-clear="" {...props.drop}>
        {props.queue && (
          <div className={QUEUE} data-queue="">
            <QueueTray>{props.queue}</QueueTray>
          </div>
        )}
        {props.attached && (
          <div className={`${CHIPS} pl-3 ${props.inPackage ? "empty:hidden" : ""}`} data-tp-part="composer-attachments">
            {props.attached}
          </div>
        )}
        {props.dropHint && <DropHint label={props.dropHint} />}
        {props.menu}
        {!props.bar && props.attach}
        {props.voice}
        {props.voice && !props.bar && <span className="size-11 shrink-0" aria-hidden="true" />}
        {!props.voice && (
          <div className={props.bar ? `${FIELD_BOX} basis-full px-2` : FIELD_BOX} data-tp-part="composer-field">
            <div className={FIELD_TEXT}>
              {props.layer}
              <textarea
                ref={grow}
                className={FIELD}
                data-tp-part="composer-input"
                rows={1}
                value={props.value}
                placeholder={props.placeholder}
                readOnly={props.busy}
                enterKeyHint="send"
                onChange={props.onChange}
                onSelect={props.onSelect}
                onClick={props.onFieldClick}
                onKeyDown={props.onKeyDown}
                onPaste={props.onPaste}
                onBlur={props.onBlur}
                onScroll={props.onScroll}
              />
            </div>
            {props.dictate}
          </div>
        )}
        {props.bar ? (
          <ChatBar lead={props.attach} start={props.bar.start} end={props.bar.end} />
        ) : (
          props.inPackage?.send
        )}
      </div>
    </form>
  )
}
