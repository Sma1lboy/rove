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
const SENT = [
  "and add a test for the cap",
  "",
  `images[0]: ${STORE}/attach-20261228-72b60283-image.png`,
  `files[1]: ${STORE}/attach-20261228-04857472-notes.md`,
  `pdf[2]: ${STORE}/attach-20261228-0a1b2c3d-spec.pdf`,
].join("\n")

function bubble(text: string): string {
  const message: RawMessage = {
    index: 0,
    role: "user",
    timestamp: "2026-12-28T10:00:00.000Z",
    blocks: [{ type: "text", text }],
  }
  const transcript = addPage(EMPTY, [message], 0)
  const [entry] = visibleEntries(transcript)
  if (!entry) throw new Error("the message made no entry")
  return renderToStaticMarkup(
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
}

test("a sent message shows its attached files by name, never as the lines Rove wrote for the engine", () => {
  const html = bubble(SENT)
  const words = html.replace(/<[^>]+>/g, " ")
  expect(words).toContain("and add a test for the cap")
  expect(words).not.toContain("files[1]")
  expect(words).not.toContain("pdf[2]")
  expect(words).not.toContain(STORE)
  expect(html).toContain('data-tp-part="entry-files"')
  expect(html).toContain('title="notes.md')
  expect(html).toContain('title="spec.pdf')
})

test("a message that only names such a line in the middle of a sentence keeps its words", () => {
  const words = bubble("why does files[1]: /tmp/a.md show up in my bubble?").replace(/<[^>]+>/g, " ")
  expect(words).toContain("files[1]: /tmp/a.md")
})
