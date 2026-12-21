import { type RowTone, rowStatusGlyph } from "@/lib/row-status-glyph"
import { breathGlyph } from "@/tui/lib/breathe"
import type { SidebarTone } from "@sma1lboy/rove-client/sidebar/row-chips.ts"
import { t } from "@sma1lboy/rove-core/i18n/index.ts"
import { DEFAULT_GLYPHS, type GlyphSet } from "@sma1lboy/rove-core/lib/pure/display/glyphs.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { isBuiltinVendor } from "@sma1lboy/rove-core/types/vendor.ts"
import type { RowStatus } from "@sma1lboy/rove-daemon/daemon/tasks/row-status.ts"

export type { SidebarTone }

export interface SidebarRowView {
  readonly titleText: string
  readonly subtitleText: string
  readonly loading: boolean
  readonly stateGlyph: string
  readonly tone: SidebarTone
  readonly spinnerFrames: readonly string[]
  readonly materializing: boolean
}

const TONES: Readonly<Record<RowTone, SidebarTone>> = {
  accent: "primary",
  warning: "warning",
  error: "error",
  muted: "textMuted",
}

export function sidebarTone(tone: RowTone): SidebarTone {
  return TONES[tone]
}

export const SPINNER_FRAME_MS = 80

export const SPINNER_TICK_CYCLE = 600

export const DONE_PULSE_MS = 600

function noTrackingSubtitle(): string {
  return t("tasks.subtitle.noTracking")
}

function materializingSubtitle(): string {
  return t("tasks.subtitle.materializing")
}

function deletionSubtitle(failed: boolean): string {
  return failed ? t("tasks.subtitle.deleteFailed") : t("tasks.subtitle.deleting")
}

function isCustomEngineTask(task: Task): boolean {
  return task.vendor !== undefined && !isBuiltinVendor(task.vendor)
}

export function rowIsLoading(status: RowStatus | undefined): boolean {
  return rowStatusGlyph(status, DEFAULT_GLYPHS).spinning
}

export function buildSidebarRowView(opts: {
  readonly task: Task
  readonly status?: RowStatus
  readonly lifecycle?: { readonly subagents: number }
  readonly spinnerFrame: number
  readonly subtitleBudget: number
  readonly truncateBranch: (branch: string, budget: number) => string
  readonly mainBranch?: string
  readonly glyphs?: GlyphSet
}): SidebarRowView {
  const { task, status } = opts
  const branch = task.branch || (opts.mainBranch ?? "")
  const glyphs = opts.glyphs ?? DEFAULT_GLYPHS
  const mark = rowStatusGlyph(status, glyphs)
  const untrackedCustomEngine = isCustomEngineTask(task) && status?.state === undefined && !mark.spinning
  const materializing = status?.kind === "busy" && status.reason === "job"
  const deleting = task.deletion?.phase === "queued" || task.deletion?.phase === "running"
  const deleteFailed = task.deletion?.phase === "error"
  const loading = mark.spinning
  const spinnerFrames = glyphs.spinner
  const stateGlyph = loading ? breathGlyph(spinnerFrames, opts.spinnerFrame) : mark.glyph
  const fallbackSubtitle = untrackedCustomEngine ? noTrackingSubtitle() : "—"
  const subagents = loading ? (opts.lifecycle?.subagents ?? 0) : 0
  const branchWithMarks = subagents > 0 && branch.length > 0 ? `${glyphs.subagent}${subagents} ${branch}` : branch
  const subtitleText =
    deleting || deleteFailed
      ? opts.truncateBranch(deletionSubtitle(deleteFailed), opts.subtitleBudget)
      : materializing
        ? opts.truncateBranch(materializingSubtitle(), opts.subtitleBudget)
        : branchWithMarks.length > 0
          ? opts.truncateBranch(branchWithMarks, opts.subtitleBudget)
          : opts.truncateBranch(fallbackSubtitle, opts.subtitleBudget)
  return {
    titleText: task.title,
    subtitleText,
    loading,
    stateGlyph,
    tone: sidebarTone(mark.tone),
    spinnerFrames,
    materializing,
  }
}

export function withSpinnerFrame(view: SidebarRowView, frame: () => number): SidebarRowView {
  if (!view.loading) return view
  const frames = view.spinnerFrames
  const spinner = breathGlyph(frames, frame())
  if (spinner === view.stateGlyph) return view
  return { ...view, stateGlyph: spinner }
}
