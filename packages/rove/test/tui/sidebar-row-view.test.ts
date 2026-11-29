/**
 * What's left here after the golden took over.
 *
 * `test/golden/sidebar-row-state.golden.txt` now enumerates
 * `buildSidebarRowView` over its whole input space — every daemon row status ×
 * deletion phase × vendor, plus the spinner sets, subagent marks and subtitle
 * truncation. Every
 * per-state assertion belongs in that table rather than here, as a second,
 * less complete copy that could disagree with it.
 *
 * What stayed is what a table of outputs cannot say:
 *
 *  - a COLLAPSE across an axis the golden deliberately excludes (persisted
 *    lifecycle status must have no effect on runtime chrome at all — the
 *    assertion is "all six statuses produce ONE projection", which is a
 *    property, not a row);
 *  - agreement BETWEEN two functions (`rowIsLoading` vs the view's own
 *    `loading`), which no single snapshot can express.
 */

import type { Task, TaskStatus } from "@sma1lboy/rove-core/types/task.ts"
import { toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { describe, expect, it } from "vitest"
import { buildSidebarRowView, rowIsLoading } from "../../src/tui/panes/sidebar/row-view.ts"

function task(overrides: Omit<Partial<Task>, "id"> & { id?: string } = {}): Task {
  return {
    id: toTaskId(overrides.id ?? "task-1"),
    title: "fix sidebar",
    repo: "/repo/rove",
    branch: "feature/sidebar",
    worktreePath: "/repo/rove/worktrees/sidebar",
    kind: "task",
    status: "backlog",
    pinned: false,
    vendor: "claude",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  } as Task
}

function view(overrides: Parameters<typeof task>[0], status?: Parameters<typeof buildSidebarRowView>[0]["status"]) {
  return buildSidebarRowView({
    task: task(overrides),
    status,
    spinnerFrame: 0,
    subtitleBudget: 80,
    truncateBranch: (branch) => branch,
  })
}

/**
 * The row is a RUNTIME projection. `TaskStatus` is the user-driven board
 * lifecycle, and letting it leak in here is how a `done` task once rendered as
 * finished while its engine was mid-turn. Stated as a collapse — all six
 * statuses must yield ONE projection — so a new status added to the union is
 * covered the day it lands, without anyone remembering to extend a table.
 */
describe("persisted lifecycle status never reaches the runtime row", () => {
  const lifecycleStatuses: readonly TaskStatus[] = ["backlog", "in_progress", "in_review", "done", "canceled", "error"]

  const projectionsFor = (extra: Parameters<typeof task>[0] = {}) =>
    lifecycleStatuses.map((status) => {
      const row = view({ ...extra, status })
      return { loading: row.loading, stateGlyph: row.stateGlyph, tone: row.tone, subtitleText: row.subtitleText }
    })

  it("does not project task lifecycle status into a branched task's runtime chrome", () => {
    const projections = projectionsFor()
    expect(new Set(projections.map((projection) => JSON.stringify(projection))).size).toBe(1)
    expect(projections[0]).toEqual({
      loading: false,
      stateGlyph: "○",
      tone: "textMuted",
      subtitleText: "feature/sidebar",
    })
  })

  it("uses the same neutral fallback for every lifecycle status when a task has no branch", () => {
    const projections = projectionsFor({ branch: "" })
    expect(new Set(projections.map((projection) => JSON.stringify(projection))).size).toBe(1)
    expect(projections[0]).toEqual({ loading: false, stateGlyph: "○", tone: "textMuted", subtitleText: "—" })
  })
})

// O11: `rowIsLoading` must stay exactly what `buildSidebarRowView` decides,
// or a row's spinner disagrees with the row. This is an agreement between
// functions, which is why it survived the move to the golden — the table
// records outputs, not that they match.
describe("rowIsLoading (spinner gate)", () => {
  const base = { spinnerFrame: 0, subtitleBudget: 80, truncateBranch: (b: string) => b } as const

  it("rowIsLoading matches buildSidebarRowView.loading across cases", () => {
    const cases = [
      { task: task({ status: "in_progress" }) },
      { task: task({ status: "backlog" }) },
      { task: task({ kind: "dir", branch: "", status: "in_progress" }) },
      { task: task({ status: "done" }), status: { kind: "busy" as const, reason: "job" as const, since: 1 } },
      { task: task({}), status: { kind: "running" as const, since: 1, state: "running" as const } },
      { task: task({}), status: { kind: "needs-input" as const, since: 1, state: "permission_needed" as const } },
      { task: task({}), status: { kind: "unseen" as const, since: 1 } },
      // A custom engine has no transcript store to watch, so its rest state is
      // "untracked" rather than idle — the one input where the two functions
      // could plausibly have been written to disagree.
      { task: task({ vendor: "my-custom-engine" }) },
      {
        task: task({ deletion: { phase: "running" as const, force: true, requestedAt: "2026-07-15T00:00:00.000Z" } }),
        status: { kind: "busy" as const, reason: "deleting" as const, since: 1 },
      },
    ]
    expect(cases.map((c) => rowIsLoading(c.status))).toEqual(
      cases.map((c) => buildSidebarRowView({ ...base, ...c }).loading),
    )
  })
})
