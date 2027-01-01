import { afterEach, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { locale } from "../src/i18n/index.ts"
import { stepBrief } from "../src/transcript/live/step-brief.ts"
import { TurnStatus } from "../src/transcript/live/turn-status.tsx"
import { parseNotice } from "../src/transcript/transcript-data.ts"
import { NoticeRow } from "../src/transcript/transcript-parts.tsx"

const was = locale.get()
afterEach(() => locale.set(was))

const words = (html: string): string =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
const MINUTE = 60_000

test("a waiting question says so in the reader's language, not by the engine's tool name", () => {
  const status = (minutes: number) => {
    const brief = stepBrief({ name: "AskUserQuestion", callId: "q" }, () => undefined, true)
    return words(
      renderToStaticMarkup(
        <TurnStatus live="t" running={brief.line} asks={brief.asks} since={Date.now() - minutes * MINUTE - 500} />,
      ),
    )
  }
  locale.set("zh")
  expect(status(19)).toBe("提问 · 已等 19 分钟")
  expect(status(125)).toBe("提问 · 已等 2 小时 5 分钟")
  expect(status(0)).toBe("提问")
  locale.set("en")
  expect(status(19)).toBe("Question · waiting 19 min")
})

test("what Rove sends to continue a session is Rove's row in the reader's language, not the owner's message", () => {
  const row = (text: string) => {
    const notice = parseNotice(text)
    if (!notice) throw new Error("not a notice")
    const entry = { index: 0, role: "system" as const, at: "", text: notice.summary, tools: [], notice }
    const html = renderToStaticMarkup(<NoticeRow entry={entry} flash={false} when="" />)
    expect(html).toContain(notice.details)
    return words(html.slice(html.indexOf("<summary"), html.indexOf("</summary>")))
  }
  locale.set("zh")
  expect(row("[ROVE CONTINUE] The previous turn was cut off before it finished.")).toBe("Rove 让它接着做")
  locale.set("en")
  expect(row("[ROVE CONTINUE] 从中断的地方继续这个任务。")).toBe("Rove told it to continue")
})

test("a background command's row is short when it worked and says what broke when it did not", () => {
  const summaryRow = (status: string) => {
    const said = `Background command "Wait a minute" ${status}`
    const text = `<task-notification>\n<status>${status}</status>\n<summary>${said}</summary>\n</task-notification>`
    const notice = parseNotice(text)
    if (!notice) throw new Error("not a notice")
    const entry = { index: 0, role: "system" as const, at: "", text: notice.summary, tools: [], notice }
    const html = renderToStaticMarkup(<NoticeRow entry={entry} flash={false} when="" />)
    expect(html).toContain("Wait a minute")
    return words(html.slice(html.indexOf("<summary"), html.indexOf("</summary>")))
  }
  locale.set("zh")
  expect(summaryRow("completed")).toBe("后台命令 已完成")
  expect(summaryRow("failed")).toBe("后台命令 失败 Wait a minute")
})
