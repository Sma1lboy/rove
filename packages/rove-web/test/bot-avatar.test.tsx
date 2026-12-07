import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { BotAvatar } from "../src/bot-avatar.tsx"
import { botBuiltinIndex } from "../src/bots.ts"

const look = { hair: "pony", color: "#e9e9ee", acc: ["scarf"] }

test("a built face layers eyes under hair and shows laptop, waiting and done artwork", () => {
  const idle = renderToStaticMarkup(
    <BotAvatar task={{ repo: "b1" }} action="idle" className="size-16" face={{ images: {}, look }} />,
  )
  expect(idle).toContain('data-tp-part="bot-eyes"')
  expect(idle.indexOf('data-tp-part="bot-eyes"')).toBeLessThan(idle.indexOf("mask-image"))

  const working = renderToStaticMarkup(
    <BotAvatar task={{ repo: "b1" }} action="working" className="size-16" face={{ images: {}, look }} />,
  )
  expect(working).toContain('data-tp-part="bot-laptop"')
  expect(working).toContain('data-tp-part="bot-laptop-lid"')
  expect(working).toContain('data-tp-part="bot-hands"')
  expect(working).toContain('data-tp-part="bot-eyes"')
  expect(working.indexOf("animate-bot-tap")).toBeLessThan(working.indexOf('data-tp-part="bot-laptop-lid"'))

  const waiting = renderToStaticMarkup(
    <BotAvatar task={{ repo: "b1" }} action="waiting" className="size-16" face={{ images: {}, look }} />,
  )
  expect(waiting).toContain('data-tp-part="bot-waiting"')
  expect(waiting).toContain('data-tp-part="bot-eyes-waiting"')

  const done = renderToStaticMarkup(
    <BotAvatar task={{ repo: "b1" }} action="done" className="size-16" face={{ images: {}, look }} />,
  )
  expect(done).toContain('data-tp-part="bot-done"')
  expect(done).toContain('data-tp-part="bot-eyes-done"')
})

test("a built-in character overlays trackable eyes only when idle with followEyes enabled", () => {
  expect(botBuiltinIndex({ repo: "/tmp/bots/rove" })).toBe(1)
  expect([0, 1]).toContain(botBuiltinIndex({ repo: "helper" }))

  const idlePlain = renderToStaticMarkup(
    <BotAvatar task={{ repo: "/tmp/bots/rove" }} action="idle" className="size-16" />,
  )
  expect(idlePlain).not.toContain('data-tp-part="bot-builtin-eyes"')

  const idleFollow = renderToStaticMarkup(
    <BotAvatar task={{ repo: "/tmp/bots/rove" }} action="idle" className="size-16" followEyes />,
  )
  expect(idleFollow).toContain('data-tp-part="bot-builtin-eyes"')

  const workFollow = renderToStaticMarkup(
    <BotAvatar task={{ repo: "/tmp/bots/rove" }} action="working" className="size-16" followEyes />,
  )
  expect(workFollow).not.toContain('data-tp-part="bot-builtin-eyes"')
})

test("a single-image face keeps its own picture without built-face overlays", () => {
  const html = renderToStaticMarkup(
    <BotAvatar task={{ repo: "b1" }} action="working" className="size-16" face={{ images: { idle: "/own.png" } }} />,
  )
  expect(html).toContain("/own.png")
  expect(html).not.toContain('data-tp-part="bot-laptop"')
  expect(html).not.toContain('data-tp-part="bot-eyes"')
})

test("an unloaded non-Rove bot shows the loading placeholder instead of a borrowed face", () => {
  const html = renderToStaticMarkup(
    <BotAvatar task={{ id: "unloaded-bot", repo: "/tmp/bots/other" }} action="idle" className="size-16" followEyes />,
  )
  expect(html).toContain("animate-pulse")
  expect(html).not.toContain("<img")
  expect(html).not.toContain('data-tp-part="bot-builtin-eyes"')
})
