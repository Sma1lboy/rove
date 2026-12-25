import { useState } from "react"
import { type ChipTone, chipTint } from "../chip"
import { cn } from "../cn"

const SIZE = {
  xs: "[--av:1.25rem]",
  sm: "[--av:1.5rem]",
  md: "[--av:2rem]",
  lg: "[--av:2.5rem]",
  xl: "[--av:3.5rem]",
} as const
const STATUS = {
  online: "bg-success",
  busy: "bg-destructive",
  away: "bg-warning",
  offline: "bg-border-strong",
} as const
const DOT_HOLE =
  "[mask-image:radial-gradient(circle_at_var(--at)_var(--at),transparent_calc(var(--dot)_+_1.5px),#000_calc(var(--dot)_+_2px))]"
const LAP_HOLE =
  "-ml-(--lap) [mask-image:radial-gradient(circle_at_calc(var(--lap)_-_var(--av)/2)_50%,transparent_calc(var(--av)/2_+_1.5px),#000_calc(var(--av)/2_+_2px))]"

export type AvatarSize = keyof typeof SIZE
export type AvatarStatus = keyof typeof STATUS

export interface Person {
  readonly name: string
  readonly src?: string
  readonly status?: AvatarStatus
  readonly tone?: ChipTone
}

export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const first = words[0] ?? ""
  if (words.length > 1) return `${[...first][0] ?? ""}${[...(words.at(-1) ?? "")][0] ?? ""}`.toUpperCase()
  const letters = [...first]
  return ((letters[0]?.codePointAt(0) ?? 0) > 0x2e7f ? (letters[0] ?? "") : letters.slice(0, 2).join("")).toUpperCase()
}

export function Avatar({
  name,
  src,
  size = "md",
  square,
  status,
  statusLabel,
  tone,
  className,
}: Person & {
  size?: AvatarSize
  square?: boolean
  statusLabel?: string
  className?: string
}) {
  const [failed, setFailed] = useState<string>()
  return (
    <span
      role="img"
      aria-label={status ? `${name}, ${statusLabel ?? status}` : name}
      className={cn(
        "relative inline-grid size-(--av) flex-none align-middle [--dot:min(calc(var(--av)*0.14),0.3125rem)]",
        SIZE[size],
        square ? "[--at:90%]" : "[--at:85.4%]",
        className,
      )}
    >
      <span
        className={cn(
          "relative grid size-full place-items-center overflow-hidden after:absolute after:inset-0 after:rounded-[inherit] after:border-hairline after:border-foreground/12 font-sans text-[length:max(calc(var(--av)*0.38),0.5625rem)] leading-none font-semibold select-none",
          square ? "rounded-[min(var(--radius-item),calc(var(--av)*0.3))]" : "rounded-control",
          status && DOT_HOLE,
          tone ? chipTint(tone) : "bg-control text-muted-foreground",
        )}
      >
        {src && failed !== src ? (
          <img
            ref={(img) => {
              if (img?.complete && img.naturalWidth === 0) setFailed(src)
            }}
            src={src}
            alt=""
            draggable={false}
            className="size-full object-cover motion-safe:animate-fade-in"
            onError={() => setFailed(src)}
          />
        ) : (
          <span aria-hidden="true">{size === "xs" ? [...initials(name)][0] : initials(name)}</span>
        )}
      </span>
      {status && (
        <span
          aria-hidden="true"
          className={cn(
            "absolute top-[calc(var(--at)_-_var(--dot))] left-[calc(var(--at)_-_var(--dot))] size-[calc(var(--dot)*2)] rounded-control transition-colors duration-180 ease-out motion-reduce:transition-none",
            STATUS[status],
          )}
        />
      )}
    </span>
  )
}

export function AvatarGroup({
  people,
  max = 4,
  size = "md",
  label,
}: {
  people: readonly Person[]
  max?: number
  size?: AvatarSize
  label?: string
}) {
  const shown = people.length > max ? people.slice(0, max - 1) : people
  const rest = people.slice(shown.length)
  return (
    <ul
      aria-label={label}
      className={cn(
        "m-0 inline-flex flex-none list-none items-center p-0 align-middle [--lap:max(1px,calc(var(--av)*0.25_-_4px))]",
        SIZE[size],
      )}
    >
      {shown.map((person, i) => (
        <li key={person.name} className={cn("grid flex-none", i > 0 && LAP_HOLE)}>
          <Avatar {...person} size={size} />
        </li>
      ))}
      {rest.length > 0 && (
        <li
          data-tip={rest.map((person) => person.name).join(", ")}
          className={cn(
            "grid size-(--av) flex-none place-items-center rounded-control bg-control font-sans text-[length:calc(var(--av)*0.36)] leading-none font-semibold text-muted-foreground tabular-nums",
            LAP_HOLE,
          )}
        >
          <span aria-hidden="true">+{rest.length}</span>
          <span className="sr-only">and {rest.length} more</span>
        </li>
      )}
    </ul>
  )
}
