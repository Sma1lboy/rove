import { afterEach, expect, test } from "bun:test"
import { locale } from "../src/i18n/index.ts"
import { compactAge } from "../src/inbox/inbox.ts"
import { duration } from "../src/review/checks-data.ts"
import { formatDuration } from "../src/routines/routine-run-log.ts"

const before = locale.get()
afterEach(() => locale.set(before))

const MINUTE = 60_000
const HOUR = 60 * MINUTE

test("short times are in Chinese when Rove is", () => {
  locale.set("zh")
  expect([5000, 13 * MINUTE, 3 * HOUR, 72 * HOUR].map(compactAge)).toEqual(["5 秒", "13 分钟", "3 小时", "3 天"])
  expect([4 * MINUTE, 2 * HOUR, 65 * MINUTE].map(formatDuration)).toEqual(["4 分钟", "2 小时", "1 小时 5 分钟"])
  expect([42_000, 192_000, 61 * MINUTE].map(duration)).toEqual(["42 秒", "3 分钟 12 秒", "1 小时 1 分钟"])
})

test("short times in English are as short as before", () => {
  locale.set("en")
  expect([5000, 13 * MINUTE, 3 * HOUR, 72 * HOUR].map(compactAge)).toEqual(["5s", "13m", "3h", "3d"])
  expect([192_000, 61 * MINUTE].map(duration)).toEqual(["3m12s", "1h01m"])
})
