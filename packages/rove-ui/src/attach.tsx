import { IconCamera, IconFileUpload, IconPhoto } from "@tabler/icons-react"
import { type ChangeEvent, useState } from "react"
import { Mark } from "./glyph"
import { haptic } from "./haptic"
import { NavButton, PhoneGroup } from "./phone"
import { Sheet } from "./sheet"

export interface Thumb {
  readonly id: string
  readonly name: string
  readonly size?: number
  readonly thumb?: string
  readonly pending?: boolean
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

const BLOCK = "size-14 rounded-sm border-hairline border-border object-cover"

function Face({ name, thumb }: Thumb) {
  if (thumb) return <img src={thumb} alt="" draggable={false} className={BLOCK} />
  const ext = name.includes(".") ? (name.split(".").pop() ?? "") : ""
  return (
    <span className={`${BLOCK} flex items-center justify-center font-mono text-meta uppercase text-muted-foreground`}>
      {ext.slice(0, 4) || "file"}
    </span>
  )
}

function Item(props: { item: Thumb; removeLabel: (name: string) => string; onRemove?: (id: string) => void }) {
  const { item, onRemove } = props
  const [added] = useState(item.pending)
  return (
    <li
      className={`group relative size-14 shrink-0 ${added ? "motion-safe:animate-rise-in" : ""}`}
      title={item.size === undefined ? item.name : `${item.name} · ${bytes(item.size)}`}
    >
      <div
        className={`transition-opacity duration-120 motion-reduce:transition-none ${item.pending ? "opacity-50" : ""}`}
      >
        <Face {...item} />
      </div>
      {onRemove && (
        <button
          type="button"
          aria-label={props.removeLabel(item.name)}
          className="absolute top-0.5 right-0.5 flex size-5 cursor-pointer items-center justify-center rounded-full border-hairline border-border bg-background p-0 text-meta leading-none text-foreground opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 touch:size-7 touch:opacity-100 touch:after:absolute touch:after:-inset-2 touch:after:content-['']"
          onClick={() => onRemove(item.id)}
        >
          <Mark is="close" />
        </button>
      )}
    </li>
  )
}

export function AttachThumbs({
  items,
  removeLabel = (name) => `Remove ${name}`,
  onRemove,
}: {
  items: readonly Thumb[]
  removeLabel?: (name: string) => string
  onRemove?: (id: string) => void
}) {
  if (items.length === 0) return null
  return (
    <ul
      className="m-0 flex min-w-0 flex-none list-none flex-wrap gap-1.5 p-0 keyboard:flex-nowrap keyboard:overflow-x-auto keyboard:scrollbar-none"
      data-field="attachments"
    >
      {items.map((item) => (
        <Item key={item.id} item={item} removeLabel={removeLabel} onRemove={onRemove} />
      ))}
    </ul>
  )
}

const HEADER = "grid grid-cols-[44px_1fr_44px] items-center gap-2 px-4 pt-2 pb-3"
const HEADING = "m-0 truncate text-center font-sans text-title font-semibold text-foreground"
const BODY = "flex flex-col gap-3 px-4 pb-2"
const ROW =
  "flex min-h-13 cursor-pointer select-none items-center gap-3.5 px-4 py-2 text-left font-sans text-body font-medium text-foreground hover:bg-accent active:bg-accent focus-within:bg-accent focus-within:outline focus-within:outline-1 focus-within:-outline-offset-1 focus-within:outline-ring"
const ICON = "size-5.5 flex-none text-foreground"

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
              <IconPhoto className={ICON} stroke={1.75} aria-hidden="true" />
              <span className="min-w-0 truncate">{photosLabel}</span>
              <input type="file" accept="image/*,video/*" multiple className="sr-only" onChange={pick(close)} />
            </label>
            <label className={ROW} data-attach-action="camera" onPointerDown={() => haptic()}>
              <IconCamera className={ICON} stroke={1.75} aria-hidden="true" />
              <span className="min-w-0 truncate">{cameraLabel}</span>
              <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={pick(close)} />
            </label>
            <label className={ROW} data-attach-action="files" onPointerDown={() => haptic()}>
              <IconFileUpload className={ICON} stroke={1.75} aria-hidden="true" />
              <span className="min-w-0 truncate">{filesLabel}</span>
              <input type="file" multiple className="sr-only" onChange={pick(close)} />
            </label>
          </PhoneGroup>
        </div>
      )}
    </Sheet>
  )
}
