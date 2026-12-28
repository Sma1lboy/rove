import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { ComposerMore } from "../src/new-session/new-session-more.tsx"

test("Start later is its own named button in the advanced row, not an item behind a More menu", () => {
  const html = renderToStaticMarkup(<ComposerMore busy={false} onLater={() => {}} onInvalid={() => {}} />)
  expect(html).toContain('data-field="later"')
  expect(html).toContain(">Start later<")
  expect(html).not.toContain('data-field="more"')
})
