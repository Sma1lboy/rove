import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { TaskRow } from "rove-bridge/protocol"
import { type PrButton, PrButtons, type PrStripState } from "../src/review/pr-actions.tsx"
import { Changed } from "../src/review/pr-strip.tsx"

const task = (changes: TaskRow["changes"]): TaskRow => ({ id: "t", kind: "task", pr: null, changes }) as TaskRow

test("the strip says how many files changed in words, so it cannot be read as added and removed lines", () => {
  const html = renderToStaticMarkup(<Changed task={task({ added: 3, deleted: 1 })} />)
  expect(html).toContain("4 files")
  expect(html).not.toContain("+3")
  expect(html).not.toContain("−1")
  expect(renderToStaticMarkup(<Changed task={task({ added: 1, deleted: 0 })} />)).toContain("1 file")
  expect(renderToStaticMarkup(<Changed task={task({ added: 0, deleted: 0 })} />)).toContain("No changes")
})

test("work that is committed is counted as commits, never as No changes", () => {
  const html = renderToStaticMarkup(<Changed task={task({ added: 0, deleted: 0, ahead: 2 })} />)
  expect(html).toContain("2 commits")
  expect(html).not.toContain("No changes")
})

const button = (action: PrButton["action"], label: string, more: Partial<PrButton> = {}): PrButton => ({
  action,
  label,
  title: label,
  busy: false,
  off: false,
  run: () => {},
  ...more,
})
const strip = (buttons: readonly PrButton[]): PrStripState => ({ buttons, commit: null, reading: false, waits: false })
const drawn = (html: string) =>
  [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/g)].map(([, attrs = "", inside = ""]) => ({
    says: inside.replace(/<[^>]*>/g, ""),
    named: /aria-label="([^"]*)"/.exec(attrs)?.[1],
    disabled: / disabled=/.test(attrs),
    busy: / aria-busy="true"/.test(attrs),
  }))

test("every action is a word, the first one last in the row, and the third goes behind More", () => {
  const html = renderToStaticMarkup(
    <PrButtons strip={strip([button("commit", "Commit"), button("land", "Land"), button("archive", "Archive")])} />,
  )
  expect(drawn(html).map(({ says, named }) => says || named)).toEqual(["More", "Land", "Commit"])
})

test("while it commits, the button says so and the others wait", () => {
  const html = renderToStaticMarkup(
    <PrButtons
      strip={strip([button("commit", "Committing", { busy: true }), button("land", "Land", { off: true })])}
      boxed
    />,
  )
  expect(drawn(html)).toEqual([
    { says: "Land", named: undefined, disabled: true, busy: false },
    { says: "Committing", named: undefined, disabled: false, busy: true },
  ])
})
