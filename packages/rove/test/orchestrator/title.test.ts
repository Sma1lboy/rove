import {
  TITLE_CHAR_CAP,
  deriveTitleFromPrompt,
  isPlaceholderDerivedBranch,
  sanitizeTaskTitle,
} from "@sma1lboy/rove-core/orchestrator/title.ts"
import { describe, expect, it } from "vitest"

describe("isPlaceholderDerivedBranch", () => {
  it("recognizes the convention-era placeholder shapes", () => {
    const id = "01HXABCDEF"
    expect(isPlaceholderDerivedBranch("new-task", id)).toBe(true)
    expect(isPlaceholderDerivedBranch("feat/new-task", id)).toBe(true)
    expect(isPlaceholderDerivedBranch("new-task-2", id)).toBe(true)
    expect(isPlaceholderDerivedBranch("fix/new-task-3", id)).toBe(true)
  })

  it("recognizes the legacy rove/ and rove/ id-suffixed placeholders", () => {
    const id = "01HXABCDEF"
    expect(isPlaceholderDerivedBranch("rove/new-task-abcdef", id)).toBe(true)
  })

  it("rejects real branch names", () => {
    const id = "01HXABCDEF"
    expect(isPlaceholderDerivedBranch("rove/real-work-abcdef", id)).toBe(false)
    expect(isPlaceholderDerivedBranch("feat/login-flow", id)).toBe(false)
    expect(isPlaceholderDerivedBranch("rove/new-task-zzzzzz", id)).toBe(false)
  })
})

describe("deriveTitleFromPrompt", () => {
  it("collapses whitespace into a one-line label", () => {
    expect(deriveTitleFromPrompt("  add   a\n  feature ")).toBe("add a feature")
  })

  it("takes only what the user wrote, not the lines that carry attached files", () => {
    const attached = "files[0]: /Users/me/.rove/attachments/note.txt\nimages[1]: C:\\shots\\a b.png"
    expect(deriveTitleFromPrompt(`Read the note\n${attached}`)).toBe("Read the note")
    expect(deriveTitleFromPrompt("files[0]: is undefined here")).toBe("files[0]: is undefined here")
  })

  it("names a session after its files when they came without any words", () => {
    expect(deriveTitleFromPrompt("files[0]: /Users/me/note.txt\nimages[1]: C:\\shots\\a b.png")).toBe(
      "note.txt, a b.png",
    )
    const stored = "/Users/me/.rove/attachments/attach-20261110-811b0b9a"
    expect(deriveTitleFromPrompt(`pdf[0]: ${stored}-季度报告.pdf`)).toBe("季度报告.pdf")
    expect(deriveTitleFromPrompt(`images[0]: ${stored}.png`)).toBe("attach-20261110-811b0b9a.png")
  })

  it("truncates with an ellipsis past the cap", () => {
    const long = "x".repeat(TITLE_CHAR_CAP + 20)
    const out = deriveTitleFromPrompt(long)
    expect(out.endsWith("…")).toBe(true)
    expect([...out].length).toBe(TITLE_CHAR_CAP + 1)
  })

  it("never splits a surrogate pair when truncating at the cap", () => {
    const prompt = `${"x".repeat(TITLE_CHAR_CAP - 1)}😀tail`
    const out = deriveTitleFromPrompt(prompt)
    expect(out.endsWith("…")).toBe(true)
    expect(out).not.toContain("�")
    expect(Buffer.from(out, "utf8").toString("utf8")).toBe(out)
  })
})

describe("sanitizeTaskTitle", () => {
  it("flattens a newline into a single space instead of letting it through", () => {
    expect(sanitizeTaskTitle("line1\nline2")).toBe("line1 line2")
    expect(sanitizeTaskTitle("a\r\nb")).toBe("a b")
  })

  it("strips every C0 control, not just the newline — they all measure zero", () => {
    expect(sanitizeTaskTitle("a\tb")).toBe("a b")
    expect(sanitizeTaskTitle("red\u001b[31mtext")).toBe("red [31mtext")
    expect(sanitizeTaskTitle("a\u0000b")).toBe("a b")
  })

  it("strips C1 controls too, which display-width scores as zero like C0", () => {
    expect(sanitizeTaskTitle("a\u009bb")).toBe("a b")
    expect(sanitizeTaskTitle("a\u0085b")).toBe("a b")
    expect(sanitizeTaskTitle("a\u0080\u009fb")).toBe("a b")
  })

  it("leaves an ordinary title — including a non-Latin one — byte-for-byte alone", () => {
    expect(sanitizeTaskTitle("fix the login flow")).toBe("fix the login flow")
    expect(sanitizeTaskTitle("修复中文标题的分支推导")).toBe("修复中文标题的分支推导")
    expect(sanitizeTaskTitle("😀😀😀")).toBe("😀😀😀")
  })

  it("reduces a control-only title to the empty string, so callers can fall back", () => {
    expect(sanitizeTaskTitle("\n\n\t ")).toBe("")
  })
})
