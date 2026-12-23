import { afterEach, expect, test } from "bun:test"
import { onAttended } from "../src/inbox/attended.ts"

const saved = { window: globalThis.window, document: globalThis.document }
afterEach(() => Object.assign(globalThis, saved))

test("a page that stops listening hears nothing from the focus change just before", async () => {
  const page = new EventTarget()
  Object.assign(globalThis, { window: page, document: { activeElement: null } })
  let heard = 0
  const stop = onAttended(() => heard++)
  page.dispatchEvent(new Event("blur"))
  await new Promise((done) => setTimeout(done))
  expect(heard).toBe(1)
  page.dispatchEvent(new Event("focus"))
  stop()
  await new Promise((done) => setTimeout(done))
  expect(heard).toBe(1)
})
