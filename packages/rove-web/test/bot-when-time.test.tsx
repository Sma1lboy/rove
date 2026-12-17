import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { WhenTime } from "../src/bots/bot-working.tsx"
import { clock } from "../src/lib/when.ts"

const tomorrow = new Date(Date.now() + 86_400_000)
tomorrow.setHours(10, 0, 0, 0)
const iso = tomorrow.toISOString()

test("a routine's next run shows only its clock on one line; the date stays for screen readers and hover", () => {
  const html = renderToStaticMarkup(<WhenTime iso={iso} clockOnly />)
  expect(html).toContain(`dateTime="${iso}"`)
  expect(html).toContain(`title="${tomorrow.toLocaleString("en-US")}"`)
  expect(html).toContain(`>${clock(tomorrow)}<span class="sr-only">`)
  expect(html).not.toContain('class="block"')
})

test("other times keep the date on its own line", () => {
  expect(renderToStaticMarkup(<WhenTime iso={iso} />)).toContain('class="block"')
})
