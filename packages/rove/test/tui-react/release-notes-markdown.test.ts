import { readFileSync } from "node:fs"
import { describe, expect, test } from "vitest"
import { releaseNotesMarkdown } from "../../src/tui-react/component/release-notes-markdown"

function changelogBodies(): Array<{ version: string; body: string }> {
  const text = readFileSync(new URL("../../CHANGELOG.md", import.meta.url), "utf8")
  const sections = text.split(/^## /m).slice(1)
  return sections.map((section) => {
    const newline = section.indexOf("\n")
    return { version: section.slice(0, newline).trim(), body: section.slice(newline + 1) }
  })
}

describe("releaseNotesMarkdown", () => {
  test("leaves no link syntax anywhere in the shipped changelog", () => {
    const bodies = changelogBodies()
    expect(bodies.length).toBeGreaterThan(20)
    const rendered = bodies.map(({ version, body }) => ({ version, text: releaseNotesMarkdown(body) }))
    expect(rendered.filter((r) => r.text.includes("](")).map((r) => r.version)).toEqual([])
    expect(rendered.filter((r) => /https?:\/\/\S+\/(pull|commit)\//.test(r.text)).map((r) => r.version)).toEqual([])
  })

  test("keeps every link label, and the markdown around it", () => {
    const body = [
      "### Patch Changes",
      "",
      "- [#1039](https://github.com/Sma1lboy/rove/pull/1039) [`76eb2e6`](https://github.com/Sma1lboy/rove/commit/76eb2e6a89) Show what changed on the first launch after an upgrade",
      "",
      "  A task can now pin a **model**, the way it pins a `--effort`.",
      "  — [@Sma1lboy](https://github.com/Sma1lboy)",
      "",
    ].join("\n")
    expect(releaseNotesMarkdown(body)).toBe(
      [
        "### Patch Changes",
        "",
        "- #1039 `76eb2e6` Show what changed on the first launch after an upgrade",
        "",
        "  A task can now pin a **model**, the way it pins a `--effort`.",
        "  — @Sma1lboy",
      ].join("\n"),
    )
  })

  test("a closing list of pull requests has no bracket to wrap after, other brackets stay", () => {
    expect(
      releaseNotesMarkdown("- Open a file. (#3880, #3889)\n- 打开文件。(#3880)\n- Files (GBK) from (#12) open."),
    ).toBe("- Open a file. #3880, #3889\n- 打开文件。 #3880\n- Files (GBK) from (#12) open.")
  })

  test("normalizes CRLF so a Windows-authored body still parses as markdown", () => {
    expect(releaseNotesMarkdown("### Patch Changes\r\n\r\n- one\r\n")).toBe("### Patch Changes\n\n- one")
  })
})
