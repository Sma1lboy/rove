import { buildSidebarRowView } from "@/tui/panes/sidebar/row-view"
import { truncateBranchLabel } from "@/tui/panes/sidebar/view-core"
import { DEFAULT_SPINNER_FRAMES } from "@sma1lboy/rove-core/engine/screen/spinner-frames.ts"
import { currentLang, setLocaleLang } from "@sma1lboy/rove-core/i18n/index.ts"
import { DEFAULT_GLYPHS } from "@sma1lboy/rove-core/lib/pure/display/glyphs.ts"
import { type Task, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { afterAll, beforeAll, expect, test } from "vitest"
import { goldenDocument, goldenPath, matchGolden } from "./golden-file"
import { prChipBlock, statusChipBlock } from "./sidebar-chip-blocks"
import {
  OMITTED_FIELDS,
  RECORDED_FIELDS,
  checkoutRowBlock,
  loadingAgreementBlock,
  spinnerBlock,
  statusCrossProduct,
  statusVsActivityBlock,
  subagentBlock,
  subtitleBudgetBlock,
  tabActivityBlock,
  vendorBlock,
} from "./sidebar-state-matrix"

const { idle: NO_STATE_GLYPH, attention: ATTENTION_GLYPH } = DEFAULT_GLYPHS

const GOLDEN = goldenPath(import.meta.url, "sidebar-row-state.golden.txt")

let restoreLang = "en"
beforeAll(() => {
  restoreLang = currentLang()
  setLocaleLang("en")
})
afterAll(() => {
  setLocaleLang(restoreLang as Parameters<typeof setLocaleLang>[0])
})

test("sidebar row state matrix matches the committed golden", () => {
  const document = goldenDocument("sidebar row state — buildSidebarRowView over its full input space", [
    { title: "daemon row status x deletion (claude cross product)", lines: statusCrossProduct() },
    { title: "vendor-sensitive subtitles", lines: vendorBlock() },
    { title: "rows with no stored branch — branch resolved from the checkout", lines: checkoutRowBlock() },
    { title: "engine-owned spinner frame sets + withSpinnerFrame overlay", lines: spinnerBlock() },
    { title: "rowIsLoading agrees with the view's own loading", lines: loadingAgreementBlock() },
    { title: "subagent marks ride the animation only", lines: subagentBlock() },
    { title: "subtitle truncation budget", lines: subtitleBudgetBlock() },
    {
      title: "persisted TaskStatus x daemon row status — board status must not reach the row",
      lines: statusVsActivityBlock(),
    },
    { title: "PR chip — conflict > failing > passing, else nothing", lines: prChipBlock() },
    { title: "board status never reaches the rail", lines: statusChipBlock() },
    { title: "tabRowActivity — which entry a TAB row may read", lines: tabActivityBlock() },
  ])

  expect(matchGolden(GOLDEN, document)).toBeNull()
})

test("no spinner frame collides with a settled-state badge glyph", () => {
  const settled = new Set(["●", NO_STATE_GLYPH, ATTENTION_GLYPH])
  const spinnerLines = spinnerBlock().filter((line) => line.includes("frames(0..25)="))
  expect(spinnerLines.length).toBeGreaterThan(0)
  const collisions = spinnerLines.flatMap((line) =>
    [...(line.split("frames(0..25)=")[1] ?? "")]
      .filter((glyph) => settled.has(glyph))
      .map((glyph) => `${glyph} in ${line}`),
  )
  expect(collisions).toEqual([])
})

test("every rendered glyph is in the font-verified vocabulary", () => {
  const VERIFIED = new Map<string, string>([
    ["○", "U+25CB — quiet; in every mono font checked"],
    ["●", "U+25CF — unread completion; ditto"],
    ["!", "ASCII — needs you"],
    ["?", "ASCII — blocked on your answer"],
    ["◇", "U+25C7 — subagent count prefix"],
    ["▴", "U+25B4 — pinned marker"],
    ...DEFAULT_SPINNER_FRAMES.map((frame) => [frame, "braille — uniform AppleBraille fallback"] as const),
  ])
  const rendered = new Set<string>([
    NO_STATE_GLYPH,
    ATTENTION_GLYPH,
    ...statusCrossProduct().flatMap((line) => [...(/ glyph=(\S+)/.exec(line)?.[1] ?? "")]),
  ])
  expect([...rendered].filter((glyph) => !VERIFIED.has(glyph))).toEqual([])
})

test("every row the matrix produces has a non-empty glyph and subtitle", () => {
  const holes = statusCrossProduct().filter(
    (line) => ![/ glyph=\S/, / title=\S/, / sub=\S/].every((re) => re.test(line)),
  )
  expect(holes).toEqual([])
})

test("every field of SidebarRowView is either recorded in the golden or explicitly omitted", () => {
  const sample = buildSidebarRowView({
    task: {
      id: toTaskId("01JCTASKTASKTASKTASKTASK"),
      title: "t",
      repo: "/repos/rove",
      branch: "feat/x",
      worktreePath: "/wt/x",
      kind: "task",
      status: "in_progress",
      pinned: false,
      vendor: "claude",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    } as Task,
    spinnerFrame: 0,
    subtitleBudget: 32,
    truncateBranch: truncateBranchLabel,
  })
  expect(Object.keys(sample).sort()).toEqual([...RECORDED_FIELDS, ...OMITTED_FIELDS].sort())
})
