import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { AppModel } from "../src/model.ts"
import { createStore } from "../src/store.ts"
import { EMPTY, type RawMessage, addPage, visibleEntries } from "../src/transcript/transcript-data.ts"
import { EntryView } from "../src/transcript/transcript-entry-view.tsx"

const model = {
  tasks: createStore({ tasks: [], gates: [] }),
  client: { on: () => () => {}, onOpen: () => () => {}, request: () => new Promise(() => {}) },
} as unknown as AppModel

const STORE = "/Users/dev/.rove/attachments"
const LONG = "quarterly-audit-log-paging-design-notes-v2.md"
const SENT = [
  "and add a test for the cap",
  "",
  `images[0]: ${STORE}/attach-20261228-72b60283-image.png`,
  `files[1]: ${STORE}/attach-20261228-04857472-${LONG}`,
  `pdf[2]: ${STORE}/attach-20261228-0a1b2c3d-spec.pdf`,
].join("\n")

function bubble(role: "user" | "assistant", text: string): { html: string; words: string } {
  const message: RawMessage = {
    index: 0,
    role,
    timestamp: "2026-12-28T10:00:00.000Z",
    blocks: [{ type: "text", text }],
  }
  const transcript = addPage(EMPTY, [message], 0)
  const [entry] = visibleEntries(transcript)
  if (!entry) throw new Error("the message made no entry")
  const html = renderToStaticMarkup(
    <EntryView
      taskId="T"
      {...transcript}
      model={model}
      entry={entry}
      live={false}
      tail={0}
      show={{}}
      flash={false}
      locale="en"
      acts={{ text: () => "", copy: () => {} }}
    />,
  )
  return { html, words: html.replace(/<[^>]+>/g, "") }
}

test("a sent message shows its attached files by name, never as the lines Rove wrote for the engine", () => {
  const { html, words } = bubble("user", SENT)
  expect(words).toContain("and add a test for the cap")
  expect(words).not.toContain("files[1]")
  expect(words).not.toContain("pdf[2]")
  expect(words).not.toContain(STORE)
  expect(html).toContain('data-tp-part="entry-files"')
  expect(words).toContain("spec.pdf")
  expect(words).toContain(LONG)
})

test("a long file name gives up its middle, so the end and the extension stay on the tile", () => {
  const { html } = bubble("user", SENT)
  const parts = /<span class="[^"]*text-ellipsis[^"]*">([^<]*)<\/span><span class="flex-none[^"]*">([^<]*)<\/span>/
  const [, start, end] = parts.exec(html) ?? []
  expect(`${start}${end}`).toBe(LONG)
  expect(end).toBe("s-v2.md")
})

test("a line that only looks like an attachment stays as written, typed mid-message or in a reply", () => {
  const typed = bubble("user", "why is this line odd?\nfiles[0]: /tmp/x.md\nit shows up in my bubble")
  expect(typed.words).toContain("files[0]: /tmp/x.md")
  expect(typed.html).not.toContain('data-tp-part="entry-files"')
  const reply = bubble(
    "assistant",
    "Rove writes an attachment for the engine as a line like this:\n\nfiles[0]: /tmp/x.md",
  )
  expect(reply.words).toContain("files[0]: /tmp/x.md")
  expect(reply.html).not.toContain('data-tp-part="entry-files"')
})
