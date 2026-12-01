import { describe, expect, it } from "vitest"
import {
  BRANCH_LABEL_MAX,
  type SearchKeystroke,
  projectScrollMaxHeightFor,
  searchQueryKeystroke,
  sidebarEmptyStateKey,
  subtitleBudgetFor,
  titleBudgetFor,
  truncateBranchLabel,
  truncateProjectFilterLabel,
} from "../../src/tui/panes/sidebar/view-core"

describe("line budgets", () => {
  it("reserves 5 cells on both lines (cards subtract live clusters), floored at 6", () => {
    expect(titleBudgetFor(24)).toBe(19)
    expect(subtitleBudgetFor(24)).toBe(19)
    expect(titleBudgetFor(4)).toBe(6)
    expect(subtitleBudgetFor(10)).toBe(6)
  })

  it("caps the PROJECTS scroll region and shrinks it to real content", () => {
    expect(projectScrollMaxHeightFor(60, 12)).toBe(10)
    expect(projectScrollMaxHeightFor(60, 1)).toBe(2)
    expect(projectScrollMaxHeightFor(16, 5)).toBe(4)
    expect(projectScrollMaxHeightFor(3, 5)).toBe(2)
  })

  it("fits the active project filter beside the PROJECTS header", () => {
    expect(truncateProjectFilterLabel({ label: "rove", sectionLabel: "PROJECTS", width: 30 })).toBe("rove")
    expect(truncateProjectFilterLabel({ label: "shushu-internship-resume", sectionLabel: "PROJECTS", width: 30 })).toBe(
      "shushu-internshi…",
    )
    expect(truncateProjectFilterLabel({ label: "长项目名称", sectionLabel: "PROJECTS", width: 17 })).toBe("长…")
    expect(truncateProjectFilterLabel({ label: "rove", sectionLabel: "PROJECTS", width: 17 })).toBe("rove")
    expect(truncateProjectFilterLabel({ label: "rove", sectionLabel: "PROJECTS", width: 16 })).toBe("ro…")
    expect(truncateProjectFilterLabel({ label: "all", sectionLabel: "PROJECTS", width: 16 })).toBe("all")
    expect(truncateProjectFilterLabel({ label: "anything", sectionLabel: "PROJECTS", width: 12 })).toBe("")
  })
})

describe("i18n key selection", () => {
  it("picks the empty-state key by search > project filter > plain", () => {
    expect(sidebarEmptyStateKey({ searching: true, projectFilter: true })).toBe("tasks.empty.noMatchSearch")
    expect(sidebarEmptyStateKey({ searching: false, projectFilter: true })).toBe("tasks.empty.noActiveProject")
    expect(sidebarEmptyStateKey({ searching: false, projectFilter: false })).toBe("tasks.empty.noActive")
  })
})

describe("searchQueryKeystroke", () => {
  const key = (over: Partial<SearchKeystroke>): SearchKeystroke => ({ defaultPrevented: false, ...over })

  it("appends printable single chars and pops on backspace", () => {
    expect(searchQueryKeystroke("ko", key({ sequence: "b" }))).toBe("kob")
    expect(searchQueryKeystroke("kob", key({ name: "backspace" }))).toBe("ko")
    expect(searchQueryKeystroke("", key({ name: "backspace" }))).toBe("")
  })

  it("ignores consumed, modifier-prefixed, and non-printable keys", () => {
    expect(searchQueryKeystroke("k", key({ sequence: "j", defaultPrevented: true }))).toBeNull()
    expect(searchQueryKeystroke("k", key({ sequence: "p", ctrl: true }))).toBeNull()
    expect(searchQueryKeystroke("k", key({ sequence: "p", meta: true }))).toBeNull()
    expect(searchQueryKeystroke("k", key({ sequence: "p", option: true }))).toBeNull()
    expect(searchQueryKeystroke("k", key({ name: "escape", sequence: "" }))).toBeNull()
    expect(searchQueryKeystroke("k", key({ name: "up", sequence: "[A" }))).toBeNull()
    expect(searchQueryKeystroke("k", key({ sequence: "" }))).toBeNull()
    expect(searchQueryKeystroke("k", key({ sequence: "" }))).toBeNull()
    expect(searchQueryKeystroke("k", key({ sequence: undefined }))).toBeNull()
  })
})

describe("row helpers", () => {
  it("truncateBranchLabel caps at BRANCH_LABEL_MAX by default", () => {
    const long = "feature/very-long-branch-name"
    expect(truncateBranchLabel(long).length).toBeLessThanOrEqual(BRANCH_LABEL_MAX)
    expect(truncateBranchLabel("main")).toBe("main")
  })
})
