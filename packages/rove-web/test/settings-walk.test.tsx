import { afterEach, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { locale } from "../src/i18n/index.ts"
import { recordPress } from "../src/keys/chord.ts"
import type { AppModel } from "../src/model.ts"
import { pushNow } from "../src/relay/web-push.ts"
import { prefsStore } from "../src/settings/prefs.ts"
import { NotificationsSection } from "../src/settings/settings-notifications.tsx"
import { searchWebSettings } from "../src/settings/settings-search.ts"

const before = prefsStore.get()
const pushBefore = pushNow.get()
afterEach(() => {
  locale.set("en")
  prefsStore.set(before)
  pushNow.set(pushBefore)
})

const press = (key: string, mods: Partial<Record<"ctrlKey" | "metaKey" | "altKey" | "shiftKey", boolean>>) => ({
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
})
const recording = { id: "task.new.global", slots: 1, got: [], prefixArmed: false }

test("a key combination Rove cannot store is named back instead of being ignored", () => {
  expect(recordPress(recording, press("N", { ctrlKey: true, shiftKey: true }), ["ctrl+a"])).toEqual({
    kind: "refused",
    keys: "ctrl+shift+n",
  })
  expect(recordPress(recording, press("P", { metaKey: true, shiftKey: true }), ["ctrl+a"])).toEqual({
    kind: "refused",
    keys: "cmd+shift+p",
  })
  expect(recordPress(recording, press("g", { ctrlKey: true }), ["ctrl+a"])).toEqual({
    kind: "done",
    mode: "direct",
    keys: ["ctrl+g"],
  })
})

const switches = (html: string) =>
  [...html.matchAll(/<button[^>]*role="switch"[^>]*>/g)].map((tag) => / disabled=""/.test(tag[0]))

test("Notify me comes first, and the switches under it are off limits while it is off", () => {
  const model = { client: {} } as unknown as AppModel
  pushNow.set("off")
  prefsStore.set({ ...before, prefs: { ...before.prefs, crossTask: true } })
  const on = renderToStaticMarkup(<NotificationsSection model={model} />)
  expect(on.indexOf("Notify me")).toBeLessThan(on.indexOf("Also when a session finishes"))
  expect(switches(on)).toEqual([false, false, false, false, false])
  prefsStore.set({ ...before, prefs: { ...before.prefs, crossTask: false } })
  expect(switches(renderToStaticMarkup(<NotificationsSection model={model} />))).toEqual([
    false,
    true,
    true,
    true,
    true,
  ])
})

test("settings search finds usage, the chat column and the phone's own rows", () => {
  for (const query of ["usage", "quota", "cost"]) expect(searchWebSettings(query)[0]?.page).toBe("usage")
  expect(searchWebSettings("chat").some((hit) => hit.id === "appearance.chatSidebar")).toBe(true)
  expect(searchWebSettings("chat").some((hit) => hit.id === "general.phoneChatFirst")).toBe(false)
  expect(searchWebSettings("chat", [], true).some((hit) => hit.id === "general.phoneChatFirst")).toBe(true)
  locale.set("zh")
  for (const query of ["用量", "额度"]) expect(searchWebSettings(query)[0]?.page).toBe("usage")
  expect(searchWebSettings("对话").some((hit) => hit.id === "appearance.chatSidebar")).toBe(true)
  expect(searchWebSettings("跨会话")[0]?.id).toBe("notifications.crossTask")
})
