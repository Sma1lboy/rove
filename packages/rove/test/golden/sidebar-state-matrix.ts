import type { SidebarRowView } from "@/tui/panes/sidebar/row-view"
import { buildSidebarRowView, rowIsLoading, withSpinnerFrame } from "@/tui/panes/sidebar/row-view"
import { tabRowActivity } from "@/tui/panes/sidebar/tree-core"
import { truncateBranchLabel } from "@/tui/panes/sidebar/view-core"
import { DEFAULT_SPINNER_FRAMES } from "@sma1lboy/rove-core/engine/screen/spinner-frames.ts"
import { type Task, type TaskDeletionPhase, type TaskStatus, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { BUILTIN_VENDORS } from "@sma1lboy/rove-core/types/vendor.ts"
import type { RowStatus } from "@sma1lboy/rove-daemon/daemon/tasks/row-status.ts"
import { pad } from "./golden-file"

export const NOW = 1_760_000_000_000

const SUBTITLE_BUDGET = 32

const BRANCH = "feat/sidebar"

const CUSTOM_VENDOR = "my-engine"

const STATUSES: ReadonlyArray<readonly [string, RowStatus | undefined]> = [
  ["-", undefined],
  ["idle", { kind: "idle", since: NOW }],
  ["idle/turn_complete", { kind: "idle", since: NOW, state: "turn_complete" }],
  ["unseen", { kind: "unseen", since: NOW, state: "turn_complete" }],
  ["running", { kind: "running", since: NOW, state: "running" }],
  ["needs-input", { kind: "needs-input", since: NOW, state: "permission_needed" }],
  ["attention/rate_limited", { kind: "attention", reason: "rate_limited", since: NOW, state: "rate_limited" }],
  ["attention/error", { kind: "attention", reason: "error", since: NOW, state: "error" }],
  ["attention/dead", { kind: "attention", reason: "dead", since: NOW, state: "dead" }],
  ["attention/restored", { kind: "attention", reason: "restored", since: 0 }],
  ["attention/delete_failed", { kind: "attention", reason: "delete_failed", since: NOW }],
  ["busy/job", { kind: "busy", reason: "job", since: NOW }],
  ["busy/deleting", { kind: "busy", reason: "deleting", since: NOW }],
]

const statusNamed = (name: string): RowStatus | undefined => STATUSES.find(([n]) => n === name)?.[1]

const DELETION_PHASES = [undefined, "queued", "running", "error"] as const

type _DeletionPhasesExhaustive = Exclude<TaskDeletionPhase, (typeof DELETION_PHASES)[number]> extends never
  ? true
  : ["DELETION_PHASES is missing a TaskDeletionPhase member"]
const _deletionPhasesExhaustive: _DeletionPhasesExhaustive = true
void _deletionPhasesExhaustive

const VENDORS: readonly string[] = [...BUILTIN_VENDORS, CUSTOM_VENDOR]

export function task(over: Partial<Task> = {}): Task {
  return {
    id: toTaskId("01JCTASKTASKTASKTASKTASK"),
    title: "fix the sidebar",
    repo: "/repos/rove",
    branch: BRANCH,
    worktreePath: "/wt/sidebar",
    kind: "task",
    status: "in_progress",
    pinned: false,
    vendor: "claude",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...over,
  } as Task
}

export const RECORDED_FIELDS = ["titleText", "stateGlyph", "tone", "loading", "materializing", "subtitleText"] as const

export const OMITTED_FIELDS = ["spinnerFrames"] as const

function row(inputs: readonly string[], view: SidebarRowView): string {
  const cells = [
    pad(`title=${view.titleText}`, 22),
    pad(`glyph=${view.stateGlyph}`, 9),
    pad(`tone=${view.tone}`, 16),
    `load=${view.loading ? 1 : 0}`,
    `matz=${view.materializing ? 1 : 0}`,
    `sub=${view.subtitleText}`,
  ]
  return `${inputs.join(" ")} | ${cells.join(" ")}`
}

function build(opts: {
  task: Task
  status?: RowStatus
  lifecycle?: { subagents: number }
  spinnerFrame?: number
  mainBranch?: string
  subtitleBudget?: number
}) {
  return buildSidebarRowView({
    task: opts.task,
    status: opts.status,
    lifecycle: opts.lifecycle,
    spinnerFrame: opts.spinnerFrame ?? 0,
    subtitleBudget: opts.subtitleBudget ?? SUBTITLE_BUDGET,
    truncateBranch: truncateBranchLabel,
    mainBranch: opts.mainBranch,
  })
}

export function statusCrossProduct(): string[] {
  const lines: string[] = []
  const vendor = "claude"
  for (const [name, status] of STATUSES) {
    for (const deletion of DELETION_PHASES) {
      const subject = task({
        vendor,
        deletion:
          deletion === undefined
            ? undefined
            : { phase: deletion, force: false, requestedAt: "2026-01-01T00:00:00.000Z" },
      })
      const view = build({ task: subject, status })
      lines.push(row([pad(`status=${name}`, 30), pad(`del=${deletion ?? "-"}`, 12), pad(`vendor=${vendor}`, 17)], view))
    }
  }
  return lines
}

export function vendorBlock(): string[] {
  return VENDORS.map((vendor) => {
    const subtitles = ["-", "idle", "running"] as const
    return `${pad(`vendor=${vendor}`, 17)} ${subtitles
      .map((name) => {
        const view = build({ task: task({ vendor }), status: statusNamed(name) })
        return `${name === "-" ? "absent" : name}=${view.subtitleText}`
      })
      .join(" | ")}`
  })
}

export function checkoutRowBlock(): string[] {
  const lines: string[] = []
  for (const mainBranch of ["main", "feat/long-running-branch", ""]) {
    for (const [name, status] of STATUSES) {
      const view = build({
        task: task({ kind: "dir", branch: "", title: "rove" }),
        status,
        mainBranch,
      })
      lines.push(row([pad(`mainBranch=${mainBranch || "-"}`, 34), pad(`status=${name}`, 30)], view))
    }
  }
  return lines
}

export function spinnerBlock(): string[] {
  const lines: string[] = []
  for (const vendor of VENDORS) {
    const frames: string[] = []
    for (let frame = 0; frame < 26; frame++) {
      const view = build({
        task: task({ vendor: vendor as Task["vendor"] }),
        status: statusNamed("running"),
        spinnerFrame: frame,
      })
      frames.push(view.stateGlyph)
    }
    lines.push(`${pad(`vendor=${vendor}`, 17)} frames(0..25)=${frames.join("")}`)
  }
  for (const [name, status] of STATUSES) {
    for (const frame of [0, 3, 14, 99]) {
      const base = build({ task: task(), status })
      let reads = 0
      const overlaid = withSpinnerFrame(base, () => {
        reads++
        return frame
      })
      const direct = build({ task: task(), status, spinnerFrame: frame })
      const sameAsDirect = RECORDED_FIELDS.every((field) => overlaid[field] === direct[field])
      lines.push(
        `${pad(`status=${name}`, 30)} ${pad(`frame=${frame}`, 10)} overlay: base=${base.stateGlyph} after=${
          overlaid.stateGlyph
        } ${pad(`tone=${overlaid.tone}`, 16)} ${pad(`sub=${overlaid.subtitleText}`, 20)} frameReads=${reads} sameObject=${
          overlaid === base ? 1 : 0
        } sameAsDirect=${sameAsDirect ? 1 : 0}`,
      )
    }
  }
  lines.push(`defaultFrames=${DEFAULT_SPINNER_FRAMES.join("")}`)
  return lines
}

export function statusVsActivityBlock(): string[] {
  const statuses: readonly TaskStatus[] = ["backlog", "in_progress", "in_review", "done", "canceled", "error"]
  const lines: string[] = []
  for (const status of statuses) {
    for (const [name, rowStatus] of STATUSES) {
      const view = build({ task: task({ status }), status: rowStatus })
      lines.push(row([pad(`status=${status}`, 20), pad(`row=${name}`, 30)], view))
    }
  }
  return lines
}

export function loadingAgreementBlock(): string[] {
  return STATUSES.map(([name, status]) => {
    const view = build({ task: task(), status })
    return `${pad(`status=${name}`, 30)} rowIsLoading=${rowIsLoading(status) ? 1 : 0} viewLoading=${view.loading ? 1 : 0}`
  })
}

export function subagentBlock(): string[] {
  const lines: string[] = []
  for (const subagents of [0, 1, 3, 12]) {
    for (const [name, status] of STATUSES) {
      for (const branch of [BRANCH, ""]) {
        const view = build({
          task: task({ branch }),
          status,
          lifecycle: { subagents },
        })
        lines.push(
          row([pad(`subagents=${subagents}`, 14), pad(`status=${name}`, 30), pad(`branch=${branch || "-"}`, 20)], view),
        )
      }
    }
  }
  return lines
}

export function subtitleBudgetBlock(): string[] {
  const lines: string[] = []
  const branch = "feature/a-very-long-branch-name-indeed"
  for (const budget of [0, 1, 4, 8, 16, 24, 40]) {
    for (const name of ["-", "running", "attention/rate_limited", "attention/error"] as const) {
      const view = build({ task: task({ branch }), status: statusNamed(name), subtitleBudget: budget })
      lines.push(row([pad(`budget=${budget}`, 11), pad(`status=${name}`, 30)], view))
    }
  }
  return lines
}

export function tabActivityBlock(): string[] {
  const lines: string[] = []
  for (const tabActivity of [undefined, "TAB"]) {
    for (const reportedTabCount of [0, 1, 2]) {
      for (const active of [false, true]) {
        const picked = tabRowActivity({
          tabId: "own",
          tabActivities: new Map([
            ...Array.from({ length: reportedTabCount }, (_, i): [string, string] => [`sibling-${i}`, "SIBLING"]),
            ...(tabActivity ? [["own", tabActivity] as [string, string]] : []),
          ]),
          ...{ taskActivity: "ROLLUP", active },
        })
        lines.push(
          `${pad(`tabActivity=${tabActivity ?? "-"}`, 20)} ${pad(`reported=${reportedTabCount}`, 12)} ${pad(
            `active=${active ? 1 : 0}`,
            10,
          )} -> ${picked ?? "<none>"}`,
        )
      }
    }
  }
  for (const active of [false, true]) {
    const picked = tabRowActivity({ tabId: "own", tabActivities: undefined, ...{ taskActivity: undefined, active } })
    lines.push(
      `${pad("tabActivity=-", 20)} ${pad("reported=0", 12)} ${pad(`active=${active ? 1 : 0}`, 10)} taskActivity=- -> ${
        picked ?? "<none>"
      }`,
    )
  }
  return lines
}
