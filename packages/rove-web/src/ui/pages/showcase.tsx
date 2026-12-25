import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Icon, type IconName } from "@sma1lboy/rove-ui/icon.tsx"
import { Fold, Swap } from "@sma1lboy/rove-ui/motion.tsx"
import { PhoneChevron } from "@sma1lboy/rove-ui/phone.tsx"
import { EASE_COLORS } from "@sma1lboy/rove-ui/recipes.ts"
import { SETTINGS_NAME, SETTINGS_NOTE } from "@sma1lboy/rove-ui/settings-recipes.ts"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { useNarrow } from "../../shell/layout.ts"
import { TONE } from "../status/tone.ts"

const calm = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches

export function Showcase({ shown, picker, children }: { shown: string; picker: ReactNode; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null)
  const last = useRef(shown)
  useEffect(() => {
    if (last.current === shown) return
    last.current = shown
    panel.current?.scrollIntoView({ block: "nearest", behavior: calm() ? "auto" : "smooth" })
  }, [shown])
  return (
    <div className="@container mt-4 narrow:mt-0">
      <div className="grid items-start gap-6 @max-[40rem]:gap-4 @min-[40rem]:grid-cols-[minmax(0,46fr)_minmax(0,54fr)]">
        <div ref={panel} className="order-2 min-w-0 scroll-my-4 @max-[40rem]:order-1">
          <div key={shown} className="@container flex flex-col gap-2 animate-blur-in motion-reduce:animate-none">
            {children}
          </div>
        </div>
        <div className="order-1 flex min-w-0 flex-col gap-5 @max-[40rem]:order-2">{picker}</div>
      </div>
    </div>
  )
}

export function PickGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1">
      <h2 className="m-0 animate-blur-in px-2 @max-[40rem]:px-4 font-sans text-meta font-medium text-muted-foreground normal-nums motion-reduce:animate-none">
        {label}
      </h2>
      <div className="flex flex-col gap-0.5 @max-[40rem]:gap-0 @max-[40rem]:overflow-hidden @max-[40rem]:rounded-panel @max-[40rem]:outline-hairline @max-[40rem]:outline-border/60 @max-[40rem]:bg-panel @max-[40rem]:[&>*+*]:before:pointer-events-none @max-[40rem]:[&>*+*]:before:absolute @max-[40rem]:[&>*+*]:before:top-0 @max-[40rem]:[&>*+*]:before:right-0 @max-[40rem]:[&>*+*]:before:left-15 @max-[40rem]:[&>*+*]:before:border-t-hairline @max-[40rem]:[&>*+*]:before:border-t-border">
        {children}
      </div>
    </section>
  )
}

export function PickRow(props: {
  id: string
  mark: ReactNode
  title: string
  note: string
  state?: { readonly text: string; readonly warn?: boolean }
  on: boolean
  onPick: () => void
}) {
  const phone = useNarrow()
  return (
    <Button
      variant="row"
      data-pick={props.id}
      aria-pressed={props.on}
      className={`relative flex min-h-13 w-full min-w-0 animate-blur-in items-center gap-3 motion-reduce:animate-none rounded-item px-2 py-1 text-left ${EASE_COLORS} active:scale-99 motion-reduce:active:scale-none focus-visible:outline-1 focus-visible:outline-ring @max-[40rem]:rounded-none @max-[40rem]:px-4 @max-[40rem]:focus-visible:-outline-offset-1 ${props.on ? "bg-selected" : "hover:bg-accent"}`}
      onClick={props.onPick}
    >
      <span className="grid size-8 flex-none items-center justify-items-start">{props.mark}</span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={SETTINGS_NAME}>{props.title}</span>
        <span className={SETTINGS_NOTE}>{props.note}</span>
      </span>
      {props.state ? (
        <Swap
          on={props.state.text}
          className={`max-w-28 flex-none truncate text-meta ${props.state.warn ? TONE.warning : TONE.success}`}
        >
          {props.state.text}
        </Swap>
      ) : phone ? (
        <PhoneChevron />
      ) : (
        <span className="flex-none text-subtle-foreground">
          <Chevron right />
        </span>
      )}
    </Button>
  )
}

export function Example({ label, note, children }: { label: string; note: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-overlay border-hairline border-border bg-background px-[var(--example-x,--spacing(3))] py-3 font-sans text-body">
      <div className="flex items-baseline justify-between gap-3 text-meta text-muted-foreground">
        <span className="min-w-0 truncate">{label}</span>
        <span className="flex-none">{note}</span>
      </div>
      {children}
    </div>
  )
}

export function CardFold({ open, row, children }: { open: boolean; row?: boolean; children: ReactNode }) {
  return (
    <Fold open={open} className={row ? (open ? "" : "before:hidden") : "-mt-2"}>
      <div className={row ? "flex flex-col gap-2 px-4 py-2" : "flex flex-col gap-2 pt-2"}>{children}</div>
    </Fold>
  )
}

export const Said = ({ children }: { children: ReactNode }) => (
  <p className="m-0 max-w-[85%] self-end rounded-overlay bg-secondary px-3 py-2 text-foreground">{children}</p>
)

export function SampleChat({ ask, by, answer }: { ask: string; by: string; answer: string }) {
  return (
    <>
      <Said>{ask}</Said>
      <div className="flex flex-col gap-0.5">
        <strong className="font-medium">{by}</strong>
        <p className="m-0 text-pretty">{answer}</p>
      </div>
    </>
  )
}

export function ExampleLine(props: {
  icon: IconName
  title: string
  note?: string
  state?: string
  tone?: keyof typeof TONE
}) {
  return (
    <div className="flex min-w-0 items-center gap-2.75 w-narrow:gap-2.25 [&+&]:border-t-hairline [&+&]:border-border [&+&]:pt-3">
      <span className="flex-none text-muted-foreground">
        <Icon name={props.icon} size="md" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={SETTINGS_NAME}>{props.title}</span>
        {props.note && <span className={SETTINGS_NOTE}>{props.note}</span>}
      </span>
      {props.state && (
        <span className={`flex-none text-meta ${props.tone ? TONE[props.tone] : "text-muted-foreground"}`}>
          {props.state}
        </span>
      )}
    </div>
  )
}

export interface BoardCard {
  readonly lane: string
  readonly title: string
  readonly ref: string
  readonly state: string
  readonly tone?: keyof typeof TONE
  readonly next: string
}

export function ExampleBoard(props: { name: string; note: string; hint: string; cards: readonly BoardCard[] }) {
  const [at, setAt] = useState<number | null>(null)
  return (
    <div className="@container min-w-0">
      <Example label={props.name} note={props.note}>
        <div className="grid gap-2 @min-[26rem]:grid-cols-3">
          {props.cards.map((card, n) => (
            <div key={card.ref} className="flex min-w-0 flex-col gap-2">
              <span className="truncate text-meta text-muted-foreground">{card.lane}</span>
              <Button
                variant="card"
                aria-pressed={at === n}
                className={`flex-1 justify-between ${EASE_COLORS} active:scale-97 motion-reduce:active:scale-none ${at === n ? "border-border-strong bg-selected" : "border-border bg-card hover:bg-accent"}`}
                onClick={() => setAt(at === n ? null : n)}
              >
                <span className={SETTINGS_NAME}>{card.title}</span>
                <span className="flex items-baseline justify-between gap-2 text-meta">
                  <span className="font-mono text-muted-foreground">{card.ref}</span>
                  <span className={`text-right ${card.tone ? TONE[card.tone] : "text-muted-foreground"}`}>
                    {card.state}
                  </span>
                </span>
              </Button>
            </div>
          ))}
        </div>
        <p className="m-0 flex min-h-5 items-center gap-2 text-meta text-muted-foreground" aria-live="polite">
          <Icon name="arrow-right" />
          <Swap on={at ?? "none"}>{at === null ? props.hint : props.cards[at]?.next}</Swap>
        </p>
      </Example>
    </div>
  )
}
