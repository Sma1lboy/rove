import { type ChangeEvent, useState } from "react"
import { Button } from "./button"
import { Spinner } from "./display/spinner"
import { haptic } from "./haptic"
import { Icon } from "./icon"
import { NavButton, PhoneGroup } from "./phone"
import { Sheet } from "./sheet"

export type ThumbState = "uploading" | "waiting" | "failed" | "restoring"

export interface Thumb {
  readonly id: string
  readonly name: string
  readonly size?: number
  readonly thumb?: string
  readonly pending?: boolean
  readonly state?: ThumbState
  readonly progress?: number
  readonly spinner?: boolean
  readonly detail?: string
  readonly canRetry?: boolean
  readonly opens?: boolean
}

function bytes(n: number): string {
  if (n < 1024) return `${n} B`
  const units = ["KB", "MB", "GB", "TB"]
  let v = n / 1024
  let i = 0
  while (v >= 1023.5 && i < units.length - 1) {
    v /= 1024
    i++
  }
  const oneDecimal = v.toFixed(1)
  return `${Number(oneDecimal) >= 100 ? Math.round(v) : oneDecimal} ${units[i]}`
}

const BLOCK = "size-14 rounded-item bg-control"
const EDGE = "outline-1 -outline-offset-1 outline-foreground/10"
const NAMED = `h-14 w-[13.5em] rounded-item bg-control text-meta ${EDGE}`
const PICTURE = /\.(?:png|jpe?g|gif|webp|avif|heic|heif|bmp|svg)$/i

function nameEnds(name: string): [string, string] {
  const dot = name.lastIndexOf(".")
  const ext = dot > 0 && name.length - dot <= 9 ? name.length - dot : 0
  const keep = Math.min(name.length, ext + 4)
  return [name.slice(0, name.length - keep), name.slice(name.length - keep)]
}

function Face({ name, thumb, size }: Thumb) {
  const [state, setState] = useState<"loading" | "shown" | "failed">("loading")
  if (thumb && state !== "failed")
    return (
      <span className={`${BLOCK} block overflow-hidden`}>
        <img
          ref={(img) => {
            if (img?.complete) setState(img.naturalWidth > 0 ? "shown" : "failed")
          }}
          src={thumb}
          alt=""
          draggable={false}
          onLoad={() => setState("shown")}
          onError={() => setState("failed")}
          className={`size-full rounded-[inherit] ${EDGE} object-cover transition-opacity duration-180 ease-out motion-reduce:transition-none ${state === "shown" ? "" : "opacity-0"}`}
        />
      </span>
    )
  const ext = name.includes(".") ? (name.split(".").pop() ?? "") : ""
  const kind = ext.slice(0, 4) || "file"
  if (PICTURE.test(name))
    return (
      <span className={`${BLOCK} flex flex-col items-start justify-between p-2 text-subtle-foreground`}>
        <Icon name="file" size="md" />
        <span className="font-mono text-meta leading-none uppercase">{kind}</span>
      </span>
    )
  const [start, end] = nameEnds(name)
  return (
    <span className={`${NAMED} flex items-center gap-2 px-2.5 text-subtle-foreground`}>
      <Icon name="file" size="md" />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex min-w-0 font-sans leading-4 font-medium text-foreground">
          <span className="min-w-0 overflow-hidden text-ellipsis whitespace-pre">{start}</span>
          <span className="flex-none whitespace-pre">{end}</span>
        </span>
        <span className="font-mono leading-none uppercase">
          {size === undefined ? kind : `${kind} · ${bytes(size)}`}
        </span>
      </span>
    </span>
  )
}

function ProgressBar({ item }: { item: Thumb }) {
  if (item.state !== "uploading" && item.state !== "waiting" && item.state !== "restoring") return null
  const part = Math.min(1, Math.max(0, item.progress ?? 0))
  return (
    <span
      role="progressbar"
      aria-label={item.detail ? `${item.name} · ${item.detail}` : item.name}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={item.state === "restoring" ? undefined : Math.round(part * 100)}
      className="absolute right-0 bottom-0 left-0 h-1.5 overflow-hidden bg-control"
    >
      <span
        style={{ width: `${Math.round(part * 100)}%` }}
        className="block h-full bg-primary transition-[width] duration-200 ease-snap motion-reduce:transition-none"
      />
    </span>
  )
}

function Busy({ item }: { item: Thumb }) {
  const percent = item.progress === undefined ? undefined : Math.round(Math.min(1, Math.max(0, item.progress)) * 100)
  return (
    <span
      role="progressbar"
      aria-label={item.detail ? `${item.name} · ${item.detail}` : item.name}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className="absolute inset-0 flex flex-col items-center justify-center gap-0.5 rounded-item bg-background/70 text-foreground"
    >
      <span aria-hidden="true" className="flex">
        <Spinner size={percent === undefined ? "md" : "sm"} />
      </span>
      {percent !== undefined && (
        <span aria-hidden="true" className="font-sans text-meta leading-none font-semibold tabular-nums">
          {percent}%
        </span>
      )}
    </span>
  )
}

const spinning = (item: Thumb): boolean => item.spinner === true && item.state !== undefined && item.state !== "failed"

function Item(props: {
  item: Thumb
  removeLabel: (name: string) => string
  openLabel: (name: string) => string
  onRemove?: (id: string) => void
  onOpen?: (id: string) => void
}) {
  const { item, onRemove, onOpen } = props
  const [added] = useState(item.pending)
  return (
    <li
      className={`group relative h-14 shrink-0 ${added ? "motion-safe:animate-rise-in" : ""}`}
      title={item.detail ?? (item.size === undefined ? item.name : `${item.name} · ${bytes(item.size)}`)}
      data-attachment-state={item.state}
    >
      <div className="relative">
        {item.opens && onOpen ? (
          <button
            type="button"
            aria-label={props.openLabel(item.name)}
            className="block cursor-pointer rounded-item border-none bg-transparent p-0 text-left focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-ring"
            onClick={() => onOpen(item.id)}
          >
            <Face {...item} />
          </button>
        ) : (
          <Face {...item} />
        )}
        {spinning(item) ? <Busy item={item} /> : <ProgressBar item={item} />}
        {item.state === "failed" && (
          <span
            role="img"
            aria-label={item.detail ? `${item.name} · ${item.detail}` : item.name}
            className="absolute right-0 bottom-0 left-0 h-1.5 bg-destructive"
          />
        )}
      </div>
      {onRemove && (
        <button
          type="button"
          aria-label={props.removeLabel(item.name)}
          className="absolute -top-1.5 -right-1.5 z-10 flex size-5 scale-75 cursor-pointer items-center justify-center rounded-icon border-none bg-transparent p-0 text-foreground opacity-0 [&>svg]:[filter:drop-shadow(0_0_1px_var(--background))_drop-shadow(0_0_2px_var(--background))_drop-shadow(0_0_2px_var(--background))] transition-[opacity,scale] duration-120 ease-snap group-focus:scale-100 group-has-focus:scale-100 group-focus:opacity-100 group-has-focus:opacity-100 group-hover:scale-100 group-hover:opacity-100 focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-ring active:scale-92 motion-reduce:transition-none touch:scale-100 touch:opacity-100 touch:after:absolute touch:after:-inset-3.25 touch:after:content-['']"
          onClick={() => onRemove(item.id)}
        >
          <Icon name="close" size="sm" />
        </button>
      )}
    </li>
  )
}

function StatusRow(props: {
  item: Thumb
  retryLabel: (name: string) => string
  removeActionLabel: string
  onRemove?: (id: string) => void
  onRetry?: (id: string) => void
}) {
  const { item } = props
  if (item.state === "failed")
    return (
      <li className="flex w-full min-w-0 flex-col gap-1 font-sans text-meta" data-attachment-state="failed">
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="min-w-0 max-w-[48%] truncate font-medium text-foreground">{item.name}</span>
          {item.detail && <span className="min-w-0 flex-1 break-words text-muted-foreground">{item.detail}</span>}
        </div>
        {(props.onRetry || props.onRemove) && (
          <div className="flex flex-wrap items-center gap-4">
            {props.onRetry && item.canRetry !== false && (
              <Button tone="clear" size="sm" onClick={() => props.onRetry?.(item.id)}>
                {props.retryLabel(item.name)}
              </Button>
            )}
            {props.onRemove && (
              <Button
                tone="clear"
                size="sm"
                className="text-destructive enabled:hover:text-destructive"
                onClick={() => props.onRemove?.(item.id)}
              >
                {props.removeActionLabel}
              </Button>
            )}
          </div>
        )}
      </li>
    )
  const waiting = item.state === "waiting"
  return (
    <li className="flex w-full min-w-0 items-baseline gap-2 font-sans text-meta" data-attachment-state={item.state}>
      <span className="min-w-0 max-w-[42%] truncate font-medium text-foreground">{item.name}</span>
      {item.detail && (
        <span className={`min-w-0 flex-1 ${waiting ? "text-warning" : "text-muted-foreground"}`}>{item.detail}</span>
      )}
    </li>
  )
}

export function AttachThumbs({
  items,
  removeLabel = (name) => `Remove ${name}`,
  openLabel = (name) => `Open ${name}`,
  retryLabel = () => "Retry",
  removeActionLabel = "Remove",
  onRemove,
  onRetry,
  onOpen,
}: {
  items: readonly Thumb[]
  removeLabel?: (name: string) => string
  openLabel?: (name: string) => string
  retryLabel?: (name: string) => string
  removeActionLabel?: string
  onRemove?: (id: string) => void
  onRetry?: (id: string) => void
  onOpen?: (id: string) => void
}) {
  if (items.length === 0) return null
  const noted = items.filter((item) =>
    spinning(item) ? item.state === "waiting" : item.state !== undefined || item.detail !== undefined,
  )
  return (
    <div className="flex w-full min-w-0 max-w-full flex-col gap-1.5">
      <ul
        className="-mt-3 -mr-3 mb-0 ml-0 flex min-w-0 flex-none list-none flex-wrap gap-2 p-0 pt-3 pr-3 keyboard:flex-nowrap keyboard:overflow-x-auto keyboard:scrollbar-none"
        data-field="attachments"
      >
        {items.map((item) => (
          <Item
            key={item.id}
            item={item}
            removeLabel={removeLabel}
            openLabel={openLabel}
            onRemove={onRemove}
            onOpen={onOpen}
          />
        ))}
      </ul>
      {noted.length > 0 && (
        <ul
          className="m-0 flex w-full min-w-0 list-none flex-col gap-1.5 p-0"
          data-attachment-status
          aria-live="polite"
        >
          {noted.map((item) => (
            <StatusRow
              key={item.id}
              item={item}
              retryLabel={retryLabel}
              removeActionLabel={removeActionLabel}
              onRemove={onRemove}
              onRetry={onRetry}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

const HEADER = "grid grid-cols-[44px_1fr_44px] items-center gap-2 px-4 pt-2 pb-3"
const HEADING = "m-0 truncate text-center font-sans text-title font-semibold text-foreground"
const BODY = "flex flex-col gap-3 px-4 pb-2"
const ROW_ICON = "grid size-9 flex-none place-items-center rounded-full bg-panel text-foreground"
const ROW =
  "flex min-h-14 cursor-pointer select-none items-center gap-3 px-3 py-2 text-left font-sans text-body font-medium text-foreground hover:bg-accent active:bg-accent focus-within:bg-accent focus-within:outline focus-within:outline-1 focus-within:-outline-offset-1 focus-within:outline-ring [--rule-x:--spacing(15)]"

export function AttachSheet({
  title = "Attach",
  closeLabel = "Close",
  photosLabel = "Photos",
  cameraLabel = "Camera",
  filesLabel = "Add files",
  onFiles,
  onClose,
}: {
  title?: string
  closeLabel?: string
  photosLabel?: string
  cameraLabel?: string
  filesLabel?: string
  onFiles: (files: File[]) => void
  onClose: () => void
}) {
  const pick = (close: () => void) => (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? [])
    e.target.value = ""
    if (files.length === 0) return
    close()
    onFiles(files)
  }
  return (
    <Sheet
      label={title}
      header={(close) => (
        <div className={HEADER}>
          <NavButton kind="close" label={closeLabel} onClick={close} />
          <h2 className={HEADING}>{title}</h2>
          <span aria-hidden="true" />
        </div>
      )}
      onClose={onClose}
    >
      {(close) => (
        <div className={BODY} data-attach-sheet>
          <PhoneGroup inset>
            <label className={ROW} data-attach-action="photos" onPointerDown={() => haptic()}>
              <span className={ROW_ICON}>
                <Icon name="photo" size="lg" />
              </span>
              <span className="min-w-0 truncate">{photosLabel}</span>
              <input type="file" accept="image/*,video/*" multiple className="sr-only" onChange={pick(close)} />
            </label>
            <label className={ROW} data-attach-action="camera" onPointerDown={() => haptic()}>
              <span className={ROW_ICON}>
                <Icon name="camera" size="lg" />
              </span>
              <span className="min-w-0 truncate">{cameraLabel}</span>
              <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={pick(close)} />
            </label>
            <label className={ROW} data-attach-action="files" onPointerDown={() => haptic()}>
              <span className={ROW_ICON}>
                <Icon name="file-upload" size="lg" />
              </span>
              <span className="min-w-0 truncate">{filesLabel}</span>
              <input type="file" multiple className="sr-only" onChange={pick(close)} />
            </label>
          </PhoneGroup>
        </div>
      )}
    </Sheet>
  )
}
