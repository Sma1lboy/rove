import { Fragment, type ReactNode, useSyncExternalStore } from "react"
import { cn } from "../cn"

const TONE = {
  fill: "bg-control text-muted-foreground",
  ghost: "bg-[color-mix(in_oklab,currentColor_16%,transparent)] text-inherit",
} as const
const CAP =
  "inline-grid h-5 min-w-5 flex-none place-items-center rounded-[calc(var(--radius-item)_-_4px)] px-1 font-mono text-meta leading-none font-medium not-italic normal-nums"

const APPLE: Record<string, readonly [string, string]> = {
  mod: ["⌘", "Command"],
  cmd: ["⌘", "Command"],
  ctrl: ["⌃", "Control"],
  alt: ["⌥", "Option"],
  shift: ["⇧", "Shift"],
}
const OTHER: Record<string, readonly [string, string]> = {
  mod: ["Ctrl", "Control"],
  cmd: ["Win", "Windows"],
  ctrl: ["Ctrl", "Control"],
  alt: ["Alt", "Alt"],
  shift: ["Shift", "Shift"],
}
const NAMED: Record<string, readonly [string, string]> = {
  enter: ["↵", "Enter"],
  esc: ["Esc", "Escape"],
  tab: ["⇥", "Tab"],
  space: ["Space", "Space"],
  backspace: ["⌫", "Backspace"],
  delete: ["Del", "Delete"],
  up: ["↑", "Up"],
  down: ["↓", "Down"],
  left: ["←", "Left"],
  right: ["→", "Right"],
}

const never = () => () => {}
const onApple = () => /Mac|iPhone|iPad/.test(navigator.platform)

export function keyParts(combo: string, apple: boolean): (readonly [string, string])[][] {
  return combo
    .trim()
    .split(/\s+/)
    .map((chord) =>
      chord.split(/(?<=.)\+/).map((key) => {
        const name = key.toLowerCase()
        return (
          (apple ? APPLE : OTHER)[name] ?? NAMED[name] ?? ([key.length === 1 ? key.toUpperCase() : key, key] as const)
        )
      }),
    )
}

export function Kbd({
  tone = "fill",
  name,
  className,
  children,
}: {
  tone?: keyof typeof TONE
  name?: string
  className?: string
  children: ReactNode
}) {
  return (
    <kbd className={cn(CAP, TONE[tone], className)}>
      {name ? (
        <>
          <span aria-hidden="true">{children}</span>
          <span className="sr-only">{name}</span>
        </>
      ) : (
        children
      )}
    </kbd>
  )
}

export function Keys({
  combo,
  apple,
  tone,
  then = "then",
  className,
}: {
  combo: string
  apple?: boolean
  tone?: keyof typeof TONE
  then?: string
  className?: string
}) {
  const detected = useSyncExternalStore(never, onApple, () => false)
  const chords = keyParts(combo, apple ?? detected)
  return (
    <kbd
      className={cn("inline-flex flex-none items-center gap-1 align-middle font-sans text-meta not-italic", className)}
    >
      {chords.map((chord, i) => (
        <Fragment key={chord.map(([, name]) => name).join("+")}>
          {i > 0 && <span className="px-0.5 text-subtle-foreground">{then}</span>}
          <span className="inline-flex items-center gap-0.5">
            {chord.map(([glyph, name]) => (
              <Kbd key={name} tone={tone} name={name === glyph ? undefined : name}>
                {glyph}
              </Kbd>
            ))}
          </span>
        </Fragment>
      ))}
    </kbd>
  )
}
