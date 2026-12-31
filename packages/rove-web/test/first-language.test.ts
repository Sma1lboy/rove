import { afterEach, expect, test } from "bun:test"
import type { BridgeClient } from "../src/bridge.ts"
import { locale } from "../src/i18n/index.ts"
import { loadPrefs, prefsStore, setPref } from "../src/settings/prefs.ts"

const was = {
  locale: locale.get(),
  prefs: prefsStore.get(),
  navigator: globalThis.navigator,
  storage: globalThis.localStorage,
}
afterEach(() => {
  Reflect.defineProperty(globalThis, "navigator", { value: was.navigator, configurable: true })
  Reflect.defineProperty(globalThis, "localStorage", { value: was.storage, configurable: true })
  prefsStore.set(was.prefs)
  locale.set(was.locale)
})

test("until a language is picked the page keeps the reader's own, and a picked one wins", async () => {
  Reflect.defineProperty(globalThis, "navigator", { value: { language: "zh-CN" }, configurable: true })
  Reflect.defineProperty(globalThis, "localStorage", { value: { setItem() {} }, configurable: true })
  let stored = ""
  const client = {
    request: async (op: string, args?: { key: string; value: string }) => {
      if (op === "prefs.set" && args?.key === "locale") stored = args.value
      return { prefs: { locale: stored }, options: {}, info: {}, themes: [], glyphSets: {} }
    },
  } as unknown as BridgeClient

  await loadPrefs(client)
  expect(locale.get()).toBe("zh")
  await setPref(client, "toast", false)
  expect(locale.get()).toBe("zh")
  expect(prefsStore.get().prefs.locale).toBe("zh")

  await setPref(client, "locale", "en")
  await loadPrefs(client)
  expect(locale.get()).toBe("en")
})
