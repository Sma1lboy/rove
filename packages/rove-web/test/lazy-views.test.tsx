import { expect, test } from "bun:test"
import { Suspense } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { chunk, view } from "../src/shell/lazy-views.tsx"

test("a lazy view never suspends (React.lazy would, then hold the view 300 ms behind the fallback): null until its chunk is in, then the view", async () => {
  const c = chunk(async () => ({ Hello: ({ name }: { name: string }) => <b>hi {name}</b> }))
  const Hello = view(c, "Hello")
  const html = () =>
    renderToStaticMarkup(
      <Suspense fallback="FALLBACK">
        <Hello name="x" />
      </Suspense>,
    )
  expect(html()).toBe("")
  await c.load()
  expect(html()).toBe("<b>hi x</b>")
})
