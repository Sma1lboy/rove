import { afterAll, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { BotHello } from "../src/bots/bot-hello.tsx"
import { locale } from "../src/i18n/index.ts"

const was = locale.get()
afterAll(() => locale.set(was))

test("the hello after /clear names the bot, and the name stays plain text", () => {
  const name = "小柚 *Bot* [x](https://a.b)"
  locale.set("en")
  const en = renderToStaticMarkup(<BotHello name={name} typed={false} />)
  expect(en).toContain("Hi! I&#x27;m 小柚 *Bot* [x](https://a.b). What would you like to talk about today?")
  expect(en).not.toMatch(/<(a|em|strong|code)\b/)
  locale.set("zh")
  expect(renderToStaticMarkup(<BotHello name="Mochi" typed={false} />)).toContain("嗨！我是Mochi。今天想聊点什么？")
})
