import { afterEach, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { WhenTime } from "../src/bots/bot-working.tsx"
import { locale } from "../src/i18n/index.ts"
import { clock, day, nextRunLabel } from "../src/lib/when.ts"

const HOUR = 3_600_000
const DAY = 24 * HOUR
const now = new Date(2026, 11, 16, 20, 0).getTime()

afterEach(() => locale.set("en"))

test("a next run under 24 hours away shows only its clock, even when it is tomorrow", () => {
  const tomorrowMorning = new Date(2026, 11, 17, 10, 0)
  expect(nextRunLabel(tomorrowMorning, now)).toBe("10:00")
  expect(nextRunLabel(now + DAY - 1, now)).toBe(clock(now + DAY - 1))
})

test("24 hours or more away adds the weekday, and a week or more away the date", () => {
  expect(nextRunLabel(now + DAY, now)).toMatch(new RegExp(`^\\S+ ${clock(now + DAY)}$`))
  expect(nextRunLabel(new Date(2026, 11, 21, 10, 0), now)).toBe("Mon 10:00")
  expect(nextRunLabel(now + 6 * DAY, now)).toBe(`${day(now + 6 * DAY)} ${clock(now + 6 * DAY)}`)
  expect(nextRunLabel(new Date(2027, 0, 16, 10, 0), now)).toBe("Jan 16 10:00")
  locale.set("zh")
  expect(nextRunLabel(new Date(2026, 11, 21, 10, 0), now)).toBe("周一 10:00")
  expect(nextRunLabel(new Date(2027, 0, 16, 10, 0), now)).toBe("1月16日 10:00")
})

test("a next run 180 days or more away says which year", () => {
  const edge = now + 180 * DAY
  expect(nextRunLabel(edge - 1, now)).toBe(`${day(edge - 1)} ${clock(edge - 1)}`)
  expect(nextRunLabel(edge, now)).toBe(`${day(edge)}, 2027 ${clock(edge)}`)
  locale.set("zh")
  expect(nextRunLabel(edge - 1, now)).toBe(`${day(edge - 1)} ${clock(edge - 1)}`)
  expect(nextRunLabel(edge, now)).toBe(`2027年${day(edge)} ${clock(edge)}`)
})

test("the routine row keeps a near run to its clock on one line, with the date for screen readers and hover", () => {
  const at = new Date(Date.now() + 2 * HOUR)
  const iso = at.toISOString()
  const html = renderToStaticMarkup(<WhenTime iso={iso} next />)
  expect(html).toContain(`dateTime="${iso}"`)
  expect(html).toContain(`title="${at.toLocaleString("en-US")}"`)
  expect(html).toMatch(new RegExp(`^<time[^>]*>${clock(at)}(<span class="sr-only">|</time>)`))
  expect(html).not.toContain('class="block"')
})

test("the routine row shows a far run's day on the same line", () => {
  const at = new Date(Date.now() + 30 * DAY)
  const html = renderToStaticMarkup(<WhenTime iso={at.toISOString()} next />)
  expect(html).toContain(`>${day(at)} ${clock(at)}</time>`)
  expect(html).toContain(`title="${at.toLocaleString("en-US")}"`)
})

test("other times keep the date on its own line", () => {
  const iso = new Date(Date.now() - 3 * DAY).toISOString()
  expect(renderToStaticMarkup(<WhenTime iso={iso} />)).toContain('class="block"')
})
