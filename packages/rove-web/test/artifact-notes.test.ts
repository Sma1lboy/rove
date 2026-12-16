import { beforeEach, describe, expect, test } from "bun:test"
import {
  addNote,
  artifactNotes,
  clearNotes,
  dropNote,
  editNote,
  notesOf,
  reviewMessage,
} from "../src/artifacts/artifact-notes.ts"
import { locale } from "../src/i18n/index.ts"

beforeEach(() => {
  artifactNotes.set({})
  locale.set("en")
})

describe("artifact notes", () => {
  test("add, edit and delete one file's notes; a blank body is refused", () => {
    expect(addNote("t1", "out/report.html", "", "   ")).toBe(false)
    addNote("t1", "out/report.html", " Summary ", "too long ")
    addNote("t1", "out/report.html", "", "chart axis unlabeled")
    const [first, second] = notesOf("t1", "out/report.html")
    expect(first).toMatchObject({ where: "Summary", body: "too long" })
    editNote("t1", "out/report.html", second?.id ?? "", "Chart", "y axis unlabeled")
    expect(editNote("t1", "out/report.html", second?.id ?? "", "", "")).toBe(false)
    dropNote("t1", "out/report.html", first?.id ?? "")
    expect(notesOf("t1", "out/report.html")).toEqual([
      { id: second?.id ?? "", where: "Chart", body: "y axis unlabeled" },
    ])
  })

  test("notes stay with their own task and path; clearing one leaves the rest", () => {
    addNote("t1", "a.md", "", "on a")
    addNote("t1", "b.png", "", "on b")
    addNote("t2", "a.md", "", "other task")
    clearNotes("t1", "a.md")
    expect(notesOf("t1", "a.md")).toEqual([])
    expect(notesOf("t1", "b.png").map((n) => n.body)).toEqual(["on b"])
    expect(notesOf("t2", "a.md").map((n) => n.body)).toEqual(["other task"])
  })

  test("the message names the path and numbers each note, indenting extra lines", () => {
    addNote("t1", "docs/plan.md", "Intro", "say who it is for")
    addNote("t1", "docs/plan.md", "", "first line\nsecond line")
    expect(reviewMessage("docs/plan.md", notesOf("t1", "docs/plan.md"))).toBe(
      "Review notes on docs/plan.md (2):\n1. [Intro] say who it is for\n2. first line\n   second line",
    )
  })

  test("nothing to send when the queue is empty", () => {
    expect(reviewMessage("a.md", notesOf("t1", "a.md"))).toBeNull()
  })
})
