import { readFileSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { isAbsolute, join } from "node:path"
import {
  type WidgetLayoutFile,
  type WidgetValues,
  readWidgetOutput,
  validateWidgetLayout,
} from "@sma1lboy/rove-mod-sdk/contract"
import { appendModLogRecord, prepareModDirs, spawnModHookProcess } from "./hook-run.ts"
import type { ModWidget } from "./manifest-widgets.ts"
import { modStateDir } from "./mod-paths.ts"

const WIDGET_TIMEOUT_MS = 10_000
const LAYOUT_MAX_BYTES = 64 * 1024

export class WidgetError extends Error {}

export interface WidgetRunOptions {
  readonly modId: string
  readonly modRoot: string
  readonly widget: ModWidget
  readonly homeDir?: string
  readonly socketPath: string
  readonly binPath: string
  readonly inFlight?: Set<() => void>
}

export function readWidgetLayout(modRoot: string, widget: ModWidget): WidgetLayoutFile {
  const path = join(modRoot, widget.layout)
  let raw: unknown
  try {
    if (statSync(path).size > LAYOUT_MAX_BYTES) throw new Error(`larger than ${LAYOUT_MAX_BYTES} bytes`)
    raw = JSON.parse(readFileSync(path, "utf8"))
  } catch (err) {
    throw new WidgetError(`${widget.layout}: ${err instanceof Error ? err.message : String(err)}`)
  }
  const read = validateWidgetLayout(raw, widget.fields)
  if (!read.ok) throw new WidgetError(`${widget.layout}: ${read.error}`)
  return read.value
}

export function widgetWatchPaths(modId: string, widget: ModWidget, homeDir?: string): string[] {
  return widget.watch.map((path) =>
    path.startsWith("~/")
      ? join(homedir(), path.slice(2))
      : isAbsolute(path)
        ? path
        : join(modStateDir(modId, homeDir), path),
  )
}

export async function runWidget(opts: WidgetRunOptions): Promise<WidgetValues> {
  const { modId, widget, homeDir } = opts
  const startedAt = Date.now()
  const label = `widget ${widget.id}`
  const timeoutMs = widget.timeoutMs ?? WIDGET_TIMEOUT_MS
  prepareModDirs(modId, homeDir)
  const run = await spawnModHookProcess(
    { ...opts, spec: widget, kind: "widget", label, extraEnv: { ROVE_MOD_WIDGET_ID: widget.id } },
    timeoutMs,
    startedAt,
  )
  const read = run.timedOut
    ? { ok: false as const, error: `did not finish in ${timeoutMs} ms` }
    : run.spawnError
      ? { ok: false as const, error: run.spawnError }
      : run.exitCode !== 0
        ? {
            ok: false as const,
            error: `exit ${run.exitCode}${run.stderr ? `: ${run.stderr.trim().slice(0, 400)}` : ""}`,
          }
        : readWidgetOutput(run.stdout, widget.fields)
  appendModLogRecord(modId, homeDir, {
    at: startedAt,
    kind: "widget",
    label,
    command: widget.command,
    exitCode: run.exitCode,
    durationMs: Date.now() - startedAt,
    ...(run.timedOut ? { timedOut: true, timeoutMs } : {}),
    ...(run.stderr ? { stderr: run.stderr } : {}),
    ...(run.spawnError ? { spawnError: run.spawnError } : {}),
    ...(read.ok ? {} : { refused: read.error }),
  })
  if (!read.ok) throw new WidgetError(read.error)
  return read.value
}
