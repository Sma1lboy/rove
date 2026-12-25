import {
  FileInput,
  FileInputDropzone,
  FileInputItem,
  FileInputItemRemove,
  FileInputList,
  FileInputTrigger,
  formatFileSize,
} from "@ui-sdk/react/file-input"
import { type ReactNode, useEffect, useState } from "react"
import { cn } from "../cn"
import { Icon } from "../icon"
import { Fold } from "../motion"

function Thumb({ file }: { file: File }) {
  const [url, setUrl] = useState<string>()
  const image = file.type.startsWith("image/")
  useEffect(() => {
    if (!image) return
    const next = URL.createObjectURL(file)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [file, image])
  return (
    <span className="relative grid size-8 flex-none place-items-center overflow-hidden rounded-[calc(var(--radius-item)-4px)] bg-raised text-muted-foreground shadow-knob">
      <Icon name={image ? "photo" : "file"} size="sm" />
      {url && (
        <img
          src={url}
          alt=""
          className="absolute inset-0 size-full animate-fade-in object-cover motion-reduce:animate-none"
          onError={() => setUrl(undefined)}
        />
      )}
    </span>
  )
}

const ZONE =
  "group/zone flex w-full min-w-0 flex-col items-center gap-2 rounded-overlay bg-control px-4 py-6 text-center font-sans transition-[background-color] duration-150 ease-out data-drag-accept:bg-[color-mix(in_oklab,var(--primary)_14%,var(--panel))] data-drag-reject:bg-[color-mix(in_oklab,var(--destructive)_12%,var(--panel))] data-disabled:opacity-50 motion-reduce:transition-none"
const BADGE =
  "grid size-9 place-items-center rounded-control bg-raised text-muted-foreground shadow-knob transition-[translate,color] duration-180 ease-snap group-data-drag-accept/zone:-translate-y-1 group-data-drag-accept/zone:text-[color-mix(in_oklab,var(--primary)_85%,var(--foreground))] group-data-drag-reject/zone:text-destructive motion-reduce:transition-none"
const BROWSE =
  "cursor-pointer rounded-control font-medium text-[color-mix(in_oklab,var(--primary)_85%,var(--foreground))] underline-offset-2 hover:underline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ring data-disabled:cursor-default data-disabled:no-underline"
const ROW =
  "flex min-w-0 items-center gap-2.5 rounded-item bg-control py-2 pr-2 pl-2.5 font-sans animate-fade-in outline-none focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-ring motion-reduce:animate-none"
const REMOVE =
  "grid size-6 flex-none cursor-pointer place-items-center rounded-control text-subtle-foreground transition-[color,background-color,scale] duration-120 ease-out hover:bg-selected hover:text-foreground active:scale-92 focus-visible:outline-1 focus-visible:outline-ring data-disabled:hidden motion-reduce:transition-none motion-reduce:active:scale-none touch:size-9"

const WHY: Record<string, string> = {
  "file-type": "is not a type this takes",
  "file-too-large": "is too large",
  "file-too-small": "is too small",
  "too-many-files": "is one file too many",
}

export interface FileState {
  readonly progress?: number
  readonly error?: string
}

export function FileDrop(props: {
  label: string
  files: readonly File[]
  onChange: (next: File[]) => void
  title?: ReactNode
  browseLabel?: string
  hint?: ReactNode
  accept?: string | readonly string[]
  maxFiles?: number
  maxSize?: number
  single?: boolean
  stateOf?: (file: File) => FileState | undefined
  why?: (reason: string) => string
  disabled?: boolean
  required?: boolean
  name?: string
}) {
  const [refused, setRefused] = useState<readonly string[]>([])
  return (
    <FileInput
      value={[...props.files]}
      onValueChange={(next) => {
        setRefused([])
        props.onChange(next)
      }}
      onReject={(rejected) =>
        setRefused(
          rejected.map(({ file, reasons }) => {
            const reason = reasons[0] ?? ""
            return `${file.name} ${props.why?.(reason) ?? WHY[reason] ?? reason}.`
          }),
        )
      }
      accept={props.accept as string | string[] | undefined}
      multiple={!props.single}
      maxFiles={props.maxFiles}
      maxSize={props.maxSize}
      disabled={props.disabled}
      required={props.required}
      name={props.name}
      className="flex w-full min-w-0 flex-col gap-2"
    >
      <FileInputDropzone className={ZONE}>
        <span className={BADGE} aria-hidden="true">
          <Icon name="file-upload" size="md" />
        </span>
        <span className="text-body text-foreground">
          {props.title ?? "Drop files here, or"}{" "}
          <FileInputTrigger aria-label={props.label} className={BROWSE}>
            {props.browseLabel ?? "browse"}
          </FileInputTrigger>
        </span>
        {props.hint && <span className="text-meta text-pretty text-subtle-foreground">{props.hint}</span>}
      </FileInputDropzone>
      <Fold open={refused.length > 0}>
        <ul role="alert" className="m-0 flex list-none flex-col gap-0.5 p-0 px-1">
          {refused.map((line) => (
            <li
              key={line}
              className="font-sans text-meta wrap-anywhere text-[color-mix(in_oklab,var(--destructive)_85%,var(--foreground))]"
            >
              {line}
            </li>
          ))}
        </ul>
      </Fold>
      <FileInputList aria-label={props.label} className="flex min-w-0 flex-col gap-1.5 empty:hidden">
        <FileInputItem className={ROW}>
          {({ file }) => {
            const state = props.stateOf?.(file)
            const busy = state?.progress !== undefined && state.progress < 1
            return (
              <>
                <Thumb file={file} />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-body font-medium text-foreground" data-tip={file.name} data-tip-cut="">
                    {file.name}
                  </span>
                  {busy ? (
                    <>
                      <progress className="sr-only" aria-label={file.name} value={state?.progress ?? 0} max={1} />
                      <span
                        aria-hidden="true"
                        className="my-1.5 h-1 overflow-hidden rounded-control bg-border-strong/25"
                      >
                        <span
                          className="block h-full rounded-control bg-primary transition-[width] duration-180 ease-out motion-reduce:transition-none"
                          style={{ width: `${(state?.progress ?? 0) * 100}%` }}
                        />
                      </span>
                    </>
                  ) : (
                    <span
                      className={cn(
                        "truncate text-meta tabular-nums",
                        state?.error
                          ? "text-[color-mix(in_oklab,var(--destructive)_85%,var(--foreground))]"
                          : "text-subtle-foreground",
                      )}
                    >
                      {state?.error ?? formatFileSize(file.size)}
                    </span>
                  )}
                </span>
                <FileInputItemRemove className={REMOVE}>
                  <Icon name="close" size="xs" />
                </FileInputItemRemove>
              </>
            )
          }}
        </FileInputItem>
      </FileInputList>
    </FileInput>
  )
}
