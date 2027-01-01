import type { ReactNode } from "react"
import { cn } from "../cn"
import { Dots } from "../dots"
import { Icon, type IconName } from "../icon"
import { iconButton } from "../recipes"
import { AI_FOCUS, AI_TINT, CopyButton } from "./copy-button"

export const MESSAGE_TEXT = "font-sans text-title leading-[1.6] text-foreground wrap-anywhere"
export const MESSAGE_BUBBLE =
  "max-w-full rounded-overlay rounded-br-[calc(var(--radius-overlay)/3)] bg-control px-4 py-2 whitespace-pre-wrap"
export const MESSAGE_META = "font-sans text-meta text-subtle-foreground tabular-nums"

const AVATAR_TONE = {
  agent: `bg-primary-soft ${AI_TINT.primary}`,
  user: "bg-control text-muted-foreground",
  ink: "bg-foreground text-background",
} as const

export function MessageAvatar({
  name,
  src,
  tone = "agent",
  className,
  children,
}: {
  name: string
  src?: string
  tone?: keyof typeof AVATAR_TONE
  className?: string
  children?: ReactNode
}) {
  const initials = name
    .split(/\s+/)
    .map((word) => [...word][0] ?? "")
    .slice(0, 2)
    .join("")
    .toUpperCase()
  return (
    <span
      role="img"
      aria-label={name}
      className={cn(
        "grid size-7 flex-none place-items-center overflow-hidden rounded-full font-sans text-[11px] leading-none font-semibold select-none [&_svg]:size-4",
        AVATAR_TONE[tone],
        className,
      )}
    >
      {src ? <img src={src} alt="" draggable={false} className="size-full object-cover" /> : (children ?? initials)}
    </span>
  )
}

export function MessageAction({
  icon,
  label,
  on,
  disabled,
  onClick,
}: {
  icon: IconName
  label: string
  on?: boolean
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={on}
      disabled={disabled}
      className={cn(iconButton({ small: true, on }), AI_FOCUS)}
      onClick={onClick}
    >
      <Icon name={icon} />
    </button>
  )
}

export type Feedback = "up" | "down" | null

export function MessageFeedback({
  value,
  onChange,
  upLabel = "Good answer",
  downLabel = "Bad answer",
}: {
  value: Feedback
  onChange: (value: Feedback) => void
  upLabel?: string
  downLabel?: string
}) {
  return (
    <>
      <MessageAction
        icon="thumb-up"
        label={upLabel}
        on={value === "up"}
        onClick={() => onChange(value === "up" ? null : "up")}
      />
      <MessageAction
        icon="thumb-down"
        label={downLabel}
        on={value === "down"}
        onClick={() => onChange(value === "down" ? null : "down")}
      />
    </>
  )
}

export function MessageActions({
  shown = "hover",
  className,
  children,
}: {
  shown?: "hover" | "always"
  className?: string
  children: ReactNode
}) {
  return (
    <div
      className={cn(
        "-mx-2 flex min-h-7 items-center gap-0.5 transition-opacity duration-120 ease-out motion-reduce:transition-none touch:gap-1",
        shown === "hover" &&
          "opacity-0 group-focus/message:opacity-100 group-has-focus/message:opacity-100 group-hover/message:opacity-100 touch:opacity-100",
        className,
      )}
    >
      {children}
    </div>
  )
}

export function MessageBranch({
  index,
  count,
  onChange,
  previousLabel = "Previous version",
  nextLabel = "Next version",
  label = (at, of) => `${at} / ${of}`,
}: {
  index: number
  count: number
  onChange: (index: number) => void
  previousLabel?: string
  nextLabel?: string
  label?: (at: number, of: number) => string
}) {
  if (count < 2) return null
  return (
    <span className="flex flex-none items-center" data-branch="">
      <MessageAction
        icon="chevron-left"
        label={previousLabel}
        disabled={index <= 0}
        onClick={() => onChange(index - 1)}
      />
      <output
        key={index}
        className={cn(MESSAGE_META, "min-w-8 px-0.5 text-center motion-safe:animate-fade-in")}
        aria-live="polite"
      >
        {label(index + 1, count)}
      </output>
      <MessageAction
        icon="chevron-right"
        label={nextLabel}
        disabled={index >= count - 1}
        onClick={() => onChange(index + 1)}
      />
    </span>
  )
}

export function MessageQuote({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <blockquote
      className={cn(
        "m-0 mb-1 line-clamp-2 max-w-full border-0 border-l-2 border-solid border-border-strong pl-2 font-sans text-body text-muted-foreground wrap-anywhere",
        className,
      )}
    >
      {children}
    </blockquote>
  )
}

export function MessageQueued({
  label = "Queued",
  onRemove,
  removeLabel = "Remove from the queue",
  className,
  children,
}: {
  label?: string
  onRemove?: () => void
  removeLabel?: string
  className?: string
  children: ReactNode
}) {
  return (
    <div className={cn("flex min-w-0 flex-col items-end gap-1 motion-safe:animate-rise-in", className)} data-queued="">
      <div
        className={cn(
          MESSAGE_TEXT,
          "max-w-[min(85%,36rem)] rounded-overlay rounded-br-[calc(var(--radius-overlay)/3)] px-4 py-2 outline-hairline outline-border-strong/70 outline-dashed",
        )}
      >
        <span className="line-clamp-2 opacity-70">{children}</span>
      </div>
      <span className={cn(MESSAGE_META, "flex min-h-7 items-center gap-1 pl-2")}>
        {label}
        {onRemove && <MessageAction icon="close" label={removeLabel} onClick={onRemove} />}
      </span>
    </div>
  )
}

const NOTICE = {
  stopped: { icon: "hand-stop", tint: "text-muted-foreground" },
  failed: { icon: "alert-triangle", tint: AI_TINT.danger },
  blocked: { icon: "shield-off", tint: AI_TINT.warning },
} as const satisfies Record<string, { icon: IconName; tint: string }>

export function MessageNotice({
  tone = "stopped",
  action,
  className,
  children,
}: {
  tone?: keyof typeof NOTICE
  action?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <div
      role={tone === "failed" ? "alert" : "status"}
      data-tone={tone}
      className={cn(
        "flex min-h-8 min-w-0 flex-wrap items-center gap-x-2 gap-y-1 font-sans text-body text-muted-foreground motion-safe:animate-rise-in",
        className,
      )}
    >
      <Icon name={NOTICE[tone].icon} className={cn("flex-none", NOTICE[tone].tint)} />
      <span className="min-w-0 grow basis-40 wrap-anywhere">{children}</span>
      {action}
    </div>
  )
}

export function MessagePending({ label = "Waiting for the first words" }: { label?: string }) {
  return (
    <output className="flex min-h-[1.6em] items-center text-subtle-foreground" aria-label={label}>
      <Dots />
    </output>
  )
}

export function Message({
  from,
  avatar,
  name,
  time,
  dateTime,
  actions,
  actionsShown,
  attachments,
  copyText,
  fresh = false,
  className,
  children,
  nameTip,
}: {
  from: "user" | "assistant"
  avatar?: ReactNode
  name?: ReactNode
  nameTip?: string
  time?: ReactNode
  dateTime?: string
  actions?: ReactNode
  actionsShown?: "hover" | "always"
  attachments?: ReactNode
  copyText?: string
  fresh?: boolean
  className?: string
  children: ReactNode
}) {
  const user = from === "user"
  const stamp = time ? (
    <time dateTime={dateTime} className={MESSAGE_META}>
      {time}
    </time>
  ) : null
  const tools =
    actions || copyText ? (
      <MessageActions shown={actionsShown} className={user ? "-mb-6 justify-end touch:mb-0" : undefined}>
        {user && stamp ? <span className="px-2">{stamp}</span> : null}
        {copyText && <CopyButton text={copyText} />}
        {actions}
      </MessageActions>
    ) : user && stamp ? (
      <span className="px-0.5">{stamp}</span>
    ) : null
  return (
    <article
      data-from={from}
      className={cn(
        "group/message flex min-w-0 gap-3",
        user && "flex-row-reverse",
        fresh && "motion-safe:animate-rise-in",
        className,
      )}
    >
      {avatar}
      <div className={cn("flex min-w-0 flex-col gap-1", user ? "max-w-[min(85%,36rem)] items-end" : "flex-1")}>
        {!user && (name || stamp) ? (
          <header className="flex min-h-7 min-w-0 items-baseline gap-2 pt-1">
            {name && (
              <span
                className="min-w-0 truncate font-sans text-body font-semibold text-foreground"
                data-tip={nameTip ?? (typeof name === "string" ? name : undefined)}
                data-tip-cut=""
              >
                {name}
              </span>
            )}
            {stamp}
          </header>
        ) : null}
        {attachments}
        <div className={cn(MESSAGE_TEXT, "min-w-0", user ? MESSAGE_BUBBLE : "w-full")}>{children}</div>
        {tools}
      </div>
    </article>
  )
}
