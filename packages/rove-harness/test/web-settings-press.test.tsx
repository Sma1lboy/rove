// @vitest-environment jsdom
import { act, type ReactElement, useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { AppModel } from "rove-web/src/model.ts"
import { AboutSection } from "rove-web/src/settings/settings-about.tsx"
import { NotificationsSection } from "rove-web/src/settings/settings-notifications.tsx"
import { McpConnector } from "rove-web/src/settings/settings-mcp-connector.tsx"
import { ChatConnector } from "rove-web/src/settings/settings-chat-connectors.tsx"
import { BotEndpoint } from "rove-web/src/settings/settings-bot-endpoint.tsx"
import { EnginesSection } from "rove-web/src/settings/settings-engines.tsx"
import { KeysSection } from "rove-web/src/settings/settings-keys.tsx"
import { VoiceSection } from "rove-web/src/voice/settings-voice.tsx"
import { SnapshotGroup } from "rove-web/src/desktop/desktop-snapshot.tsx"
import { UpdateView } from "rove-web/src/desktop/update-view.tsx"
import { WelcomePane } from "rove-web/src/shell/welcome-view.tsx"
import { NewTokenDialog } from "rove-web/src/inbox/inbox-new-channel.tsx"
import { openNewBot } from "rove-web/src/bots/bots-dialog.tsx"
import { useModChords } from "rove-web/src/keys/mod-keys.ts"
import { BrowserOwnerSwitch } from "rove-web/src/browser/browser-chrome.tsx"
import { useNativeBrowser } from "rove-web/src/browser/use-native-browser.ts"
import { ParticipantApp } from "rove-web/src/relay/participant/participant-view.tsx"
import { prefsStore } from "rove-web/src/settings/prefs.ts"
import { userKeys, DEFAULT_USER_KEYS } from "rove-web/src/keys/user-keys.ts"
import { locale } from "rove-web/src/i18n/index.ts"
import { menu, dialog, toast, toasts } from "rove-web/src/ui.ts"

const push = vi.hoisted(() => ({
  enables: [] as Array<{
    resolve: (value: string) => void
    reject: (err: Error) => void
  }>,
}))

vi.mock("rove-web/src/relay/web-push.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("rove-web/src/relay/web-push.ts")>()
  return {
    ...actual,
    pushState: () => Promise.resolve("off"),
    enablePush: () =>
      new Promise<string>((resolve, reject) => {
        push.enables.push({ resolve, reject })
      }),
    disablePush: () => Promise.resolve("off"),
  }
})

vi.hoisted(() => {
  for (const name of ["localStorage", "sessionStorage"]) {
    const values = new Map<string, string>()
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key),
        clear: () => values.clear(),
      },
    })
  }
  window.matchMedia = (query: string) =>
    ({
      matches: query.includes("reduced-motion"),
      addEventListener() {},
      removeEventListener() {},
    }) as never
  Element.prototype.scrollIntoView = () => {}
  class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { IntersectionObserver: NoopObserver, ResizeObserver: NoopObserver })
  Object.defineProperty(document, "fonts", { configurable: true, value: { ready: Promise.resolve() } })
})

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const container = document.createElement("div")
document.body.append(container)
let root: ReturnType<typeof createRoot> | undefined
const prefsBefore = prefsStore.get()

beforeEach(() => {
  locale.set("en")
  menu.set(null)
  dialog.set(null)
  toasts.set([])
  push.enables = []
  userKeys.set(DEFAULT_USER_KEYS)
  prefsStore.set({ ...prefsBefore, prefs: { ...prefsBefore.prefs, crossTask: true } })
  Element.prototype.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: 120, bottom: 24, width: 120, height: 24, x: 0, y: 0, toJSON() {} }) as DOMRect
})

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  container.replaceChildren()
  prefsStore.set(prefsBefore)
  menu.set(null)
  dialog.set(null)
  toasts.set([])
  userKeys.set(DEFAULT_USER_KEYS)
  delete (window as { roveDesktop?: unknown }).roveDesktop
  vi.restoreAllMocks()
})

type Reply = (op: string, args: Record<string, unknown>) => unknown
interface Pending {
  op: string
  args: Record<string, unknown>
  resolve: (value: unknown) => void
  reject: (err: Error) => void
}
const deferred = () => Promise.withResolvers<unknown>()
function OpenBot({ model }: { model: AppModel }) {
  const [view] = useState(() => {
    openNewBot(model, undefined, "own")
    return dialog.get()
  })
  return <>{view}</>
}

async function show(
  view: (model: AppModel, client: BridgeClient) => ReactElement,
  reply: Reply,
  prepare?: (model: AppModel) => void,
): Promise<{ model: AppModel; client: BridgeClient; sent: Pending[] }> {
  const client = new BridgeClient("ws://test", "test")
  const sent: Pending[] = []
  vi.spyOn(client, "request").mockImplementation(((op: string, args: Record<string, unknown> = {}) => {
    const made = reply(op, args)
    if (made instanceof Promise) {
      const one: Pending = { op, args, resolve: () => {}, reject: () => {} }
      void made.then(
        (value) => one.resolve(value),
        (err) => one.reject(err),
      )
      sent.push(one)
      return made
    }
    return Promise.resolve(made)
  }) as never)
  const model = new AppModel(client)
  client.conn.set({ state: "open", hello: null, failures: 0 } as never)
  prepare?.(model)
  root = createRoot(container)
  await act(async () => root?.render(view(model, client)))
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  return { model, client, sent }
}

const click = (el: Element | null | undefined) => act(async () => (el as HTMLElement | null)?.click())
const flush = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve()
}
const typeIn = (input: HTMLInputElement | HTMLTextAreaElement, text: string) =>
  act(async () => {
    let proto = Object.getPrototypeOf(input)
    while (proto && !Object.getOwnPropertyDescriptor(proto, "value")) proto = Object.getPrototypeOf(proto)
    Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(input, text)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
const pressKey = (el: Element, key: string) =>
  act(async () => {
    el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))
  })
const button = (text: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.trim().includes(text))
const toasted = (text: string) => toasts.get().some((one) => one.text.includes(text))

test("push switch moves on the click and rolls back at once when push refuses", async () => {
  const view = await show(
    (model) => <NotificationsSection model={model} />,
    () => ({}),
  )
  await act(async () => flush())
  const knob = document.querySelector('[data-setting-id="notifications.push"] [role=switch]') as HTMLButtonElement
  expect(knob.getAttribute("aria-checked")).toBe("false")
  await click(knob)
  expect(knob.getAttribute("aria-checked")).toBe("true")
  expect(push.enables).toHaveLength(1)
  await act(async () => {
    push.enables[0]?.reject(new Error("refused"))
    await flush()
  })
  expect(knob.getAttribute("aria-checked")).toBe("false")
  expect(container.textContent).toContain("refused")
  expect(view.model).toBeDefined()
})

test("the MCP mode pick shows the new mode before the reply and rolls back on refusal", async () => {
  let mode = "full"
  const saves: Array<ReturnType<typeof deferred>> = []
  await show(
    (model) => <McpConnector model={model} />,
    (op, args) => {
      if (op === "mcp.status")
        return {
          enabled: true,
          running: true,
          host: "h",
          configuredPort: 1,
          port: 1,
          endpointUrl: "http://h:1/mcp",
          mode,
          tokenConfigured: false,
          lastError: null,
        }
      if (op === "mcp.configure") {
        const save = deferred()
        saves.push(save)
        return save.promise
      }
      return {}
    },
  )
  const select = document.querySelector("[aria-haspopup=menu]") as HTMLButtonElement
  await click(select)
  const item = menu.get()?.items.find((one) => one.label.startsWith("Standard"))
  expect(item).toBeDefined()
  await act(async () => item?.run?.())
  expect(select.textContent).toContain("Standard")
  await act(async () => {
    saves[0]?.reject(new Error("refused"))
    await flush()
  })
  expect(select.textContent).toContain("Full")
  expect(locale.get()).toBe("en")
  mode = "full"
})

test("the chat connector bot pick shows the picked bot before the handoff answers", async () => {
  let readsDone = 0
  const row = { id: "lark", connected: true, connectable: true, allow: [], tone: "plain", botTaskId: null as string | null }
  const chat = { connectors: [row] }
  const reads: Array<ReturnType<typeof deferred>> = []
  const updates: Array<ReturnType<typeof deferred>> = []
  const { model } = await show(
    (m) => <ChatConnector model={m} id="lark" />,
    (op) => {
      if (op === "connectors.chat") {
        if (readsDone === 0) {
          readsDone++
          return chat
        }
        const read = deferred()
        reads.push(read)
        return read.promise
      }
      if (op === "connectors.chatUpdate") {
        const update = deferred()
        updates.push(update)
        return update.promise
      }
      return {}
    },
  )
  act(() => {
    model.tasks.set({
      tasks: [{ id: "B-1", label: "Helper", repo: "/bots/helper", connector: "bot" }],
      attention: [],
    } as never)
  })
  const select = [...document.querySelectorAll<HTMLButtonElement>("button[aria-haspopup=menu]")].find((b) =>
    b.getAttribute("aria-label")?.startsWith("Answered by"),
  )
  expect(select, container.textContent ?? "").toBeDefined()
  await click(select)
  const item = menu.get()?.items.find((one) => one.label === "Helper")
  await act(async () => item?.run?.())
  expect(select?.textContent).toContain("Helper")
  await act(async () => {
    reads[0]?.resolve(chat)
    await flush()
  })
  expect(updates).toHaveLength(1)
  await act(async () => {
    row.botTaskId = "B-1"
    updates[0]?.resolve({})
    await flush()
  })
  expect(reads).toHaveLength(2)
  expect(select?.textContent).toContain("Helper")
  await act(async () => {
    reads[1]?.resolve(chat)
    await flush()
  })
  expect(select?.textContent).toContain("Helper")
})

test("the chat connector rolls back at once when the handoff is refused", async () => {
  let readsDone = 0
  const row = { id: "lark", connected: true, connectable: true, allow: [], tone: "plain", botTaskId: null as string | null }
  const chat = { connectors: [row] }
  const read = deferred()
  const { model } = await show(
    (m) => <ChatConnector model={m} id="lark" />,
    (op) => {
      if (op === "connectors.chat") {
        if (readsDone === 0) {
          readsDone++
          return chat
        }
        return read.promise
      }
      return {}
    },
  )
  act(() => {
    model.tasks.set({
      tasks: [{ id: "B-1", label: "Helper", repo: "/bots/helper", connector: "bot" }],
      attention: [],
    } as never)
  })
  const select = [...document.querySelectorAll<HTMLButtonElement>("button[aria-haspopup=menu]")].find((b) =>
    b.getAttribute("aria-label")?.startsWith("Answered by"),
  )
  await click(select)
  const item = menu.get()?.items.find((one) => one.label === "Helper")
  await act(async () => item?.run?.())
  expect(select?.textContent).toContain("Helper")
  await act(async () => {
    read.reject(new Error("refused"))
    await flush()
  })
  expect(select?.textContent).toContain("No bot")
})

test("the voice backend pick settles on refusal with the ErrorLine, and server errors reject", async () => {
  const saves: Array<ReturnType<typeof deferred>> = []
  const status = {
    up: false,
    ready: false,
    model: null,
    warmMs: null,
    error: null,
    port: null,
    available: false,
    setup: {
      localSupported: true,
      localInstalled: false,
      install: { phase: "idle", line: null },
      backend: "off",
      cloud: { baseURL: "", model: "", hasKey: true },
      blocked: null,
    },
  }
  await show(
    (m) => <VoiceSection client={m.client} />,
    (op) => {
      if (op === "voice.status") return status
      if (op === "voice.configure") {
        const save = deferred()
        saves.push(save)
        return save.promise
      }
      return {}
    },
  )
  const cloud = [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Cloud")
  expect(cloud).toBeDefined()
  await click(cloud)
  const isChecked = (el: Element | undefined) => el?.hasAttribute("data-checked") === true
  expect(isChecked([...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Cloud"))).toBe(true)
  await act(async () => {
    saves[0]?.reject(new Error("refused"))
    await flush()
  })
  expect(isChecked([...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Off"))).toBe(true)
  expect(container.textContent).toContain("refused")
})

test("the sign-in mode choice shows the pick at once, and the password save is busy once", async () => {
  const saves: Array<ReturnType<typeof deferred>> = []
  const auth = { mode: "open", modes: ["open", "password", "token"], hasPassword: false, minPassword: 4 }
  await show(
    (m) => <AboutSection client={m.client} />,
    (op) => {
      if (op === "auth.status") return auth
      if (op === "auth.setMode") {
        const save = deferred()
        saves.push(save)
        return save.promise
      }
      if (op === "prefs.get") return { prefs: prefsStore.get().prefs }
      return {}
    },
  )
  const token = [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Token link")
  expect(token, container.textContent ?? "").toBeDefined()
  await click(token)
  expect([...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Token link")?.hasAttribute("data-checked")).toBe(true)
  auth.mode = "token"
  await act(async () => {
    saves[0]?.resolve({})
    await flush()
  })
  const passwordMode = [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Password")
  expect(passwordMode, container.textContent ?? "").toBeDefined()
  await click(passwordMode)
  const password = container.querySelector("input[type=password]") as HTMLInputElement
  expect(password, container.textContent ?? "").toBeDefined()
  await typeIn(password, "secret12")
  const save = button("Save")
  expect(save).toBeDefined()
  await click(save)
  expect(save?.getAttribute("aria-busy")).toBe("true")
  await click(save)
  expect(saves).toHaveLength(2)
  await act(async () => {
    saves[1]?.reject(new Error("bad password"))
    await flush()
  })
  expect(save?.getAttribute("aria-busy")).toBeNull()
  expect(container.textContent).toContain("bad password")
})

test("a keybinding save shows the reset at once and puts it back on refusal", async () => {
  const saves: Array<ReturnType<typeof deferred>> = []
  const keys = {
    ...DEFAULT_USER_KEYS,
    exists: true,
    rows: [{ id: "task.new.global", keys: [], prefixKeys: ["y"] }],
  }
  let saved = 0
  await show(
    (m) => <KeysSection model={m} />,
    (op) => {
      if (op === "keybindings.get") return keys
      if (op === "keybindings.set") {
        const save = deferred()
        save.op = op
        saves.push(save)
        saved++
        return save.promise
      }
      return {}
    },
  )
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
  expect(userKeys.get().rows.some((row) => row.id === "task.new.global")).toBe(true)
  const reset = button("Reset")
  expect(reset).toBeDefined()
  await click(reset)
  expect(userKeys.get().rows.some((row) => row.id === "task.new.global")).toBe(false)
  expect(saved).toBe(1)
  await act(async () => {
    saves[0]?.reject(new Error("refused"))
    await flush()
  })
  expect(userKeys.get().rows.some((row) => row.id === "task.new.global")).toBe(true)
  expect(toasted("refused")).toBe(true)
})

const enginesReply = () => ({
  defaultId: "claude",
  engines: [
    {
      id: "claude",
      name: "Claude",
      builtin: true,
      custom: false,
      enabled: true,
      isDefault: true,
      canBeDefault: false,
      binary: "claude",
      customized: false,
      protocol: null,
      binaryFound: true,
      binaryPath: "/bin/claude",
      login: "yes",
      hooks: "installed",
      markers: true,
      screen: false,
      setUp: { state: "in" as string },
    },
    {
      id: "codex",
      name: "Codex",
      builtin: true,
      custom: false,
      enabled: true,
      isDefault: false,
      canBeDefault: true,
      binary: "codex",
      customized: true,
      protocol: null,
      binaryFound: true,
      binaryPath: "/bin/codex",
      login: "yes",
      hooks: "outdated",
      markers: true,
      screen: false,
      setUp: { state: "failed", file: "/home/me/.codex/hooks.json", unreadable: true, reason: "not valid JSON" },
    },
  ],
})

test("making an engine default shows at once, and engine buttons send once while busy", async () => {
  let settings = enginesReply()
  const saves: Record<string, ReturnType<typeof deferred>[]> = {}
  const track = (op: string) => {
    const save = deferred()
    ;(saves[op] ??= []).push(save)
    return save.promise
  }
  await show(
    (m) => <EnginesSection model={m} />,
    (op) => {
      if (op === "engines.settings") return settings
      if (op === "bots.endpoint") return { baseUrl: "", model: "", keyHint: "" }
      if (op === "prefs.get") return { prefs: prefsStore.get().prefs }
      if (op === "engines.list") return {
        engines: [
          { id: "codex", icon: { viewBox: "0 0 14 14", paths: [], image: "data:image/png;base64,AA==" } },
        ],
      }
      if (
        op === "engine.setDefault" ||
        op === "engine.reset" ||
        op === "engine.setOrder" ||
        op === "engine.setUp" ||
        op === "engine.takeOut" ||
        op === "engine.setIcon"
      )
        return track(op)
      return {}
    },
  )
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
  const makeDefault = button("Make default")
  expect(makeDefault, container.textContent ?? "").toBeDefined()
  await click(makeDefault)
  expect(document.querySelector('[data-engine="codex"]')?.textContent).toContain("Default")
  await act(async () => {
    saves["engine.setDefault"]?.[0]?.resolve({})
    await flush()
  })
  settings = { ...enginesReply(), defaultId: "codex" }
  const reset = button("Reset")
  expect(reset, container.textContent ?? "").toBeDefined()
  await click(reset)
  expect(reset?.getAttribute("aria-busy")).toBe("true")
  await click(reset)
  expect(saves["engine.reset"]).toHaveLength(1)
  await act(async () => {
    saves["engine.reset"]?.[0]?.reject(new Error("refused"))
    await flush()
  })
  expect(reset?.getAttribute("aria-busy")).toBeNull()
  const defaultIcon = button("Default icon")
  expect(defaultIcon, container.textContent ?? "").toBeDefined()
  await click(defaultIcon)
  expect(button("Default icon")).toBeUndefined()
  await act(async () => {
    saves["engine.setIcon"]?.[0]?.resolve({})
    await flush()
  })
  const again = button("Try again")
  expect(again, container.textContent ?? "").toBeDefined()
  await click(again)
  expect(again?.getAttribute("aria-busy")).toBe("true")
  await click(again)
  expect(saves["engine.setUp"]).toHaveLength(1)
  settings = { ...settings, engines: settings.engines.map((e) => ({ ...e, setUp: { state: "in" } })) }
  await act(async () => {
    saves["engine.setUp"]?.[0]?.resolve({})
    await flush()
  })
  expect(button("Try again")).toBeUndefined()
  await click(button("Take Rove out of Codex"))
  expect(saves["engine.takeOut"]).toHaveLength(1)
  await act(async () => {
    saves["engine.takeOut"]?.[0]?.resolve({})
    await flush()
  })
  settings = { ...settings, engines: settings.engines.map((e) => ({ ...e, setUp: { state: "out" } })) }
  await click(button("Take Rove out of all agents"))
  await act(async () => {
    saves["engine.takeOut"]?.[1]?.resolve({ left: [] })
    await flush()
  })
  expect(button("Take Rove out of all agents")).toBeUndefined()
  expect(button("Set up Rove in all agents")).toBeDefined()
})

test("the bot endpoint queues different saves in order and keeps the newer field when an older reply lands", async () => {
  const saves: Array<ReturnType<typeof deferred>> = []
  let endpoint = { baseUrl: "", model: "", keyHint: "" }
  const { sent } = await show(
    (m) => <BotEndpoint client={m.client} />,
    (op) => {
      if (op === "bots.endpoint") return endpoint
      if (op === "bots.endpointSet") {
        const save = deferred()
        saves.push(save)
        return save.promise
      }
      return {}
    },
  )
  await act(async () => flush())
  const url = container.querySelector('[data-setting-id="bots.endpoint.url"] input, [data-setting-id="bots.endpoint.url"] textarea') as HTMLInputElement
  const model = container.querySelector('[data-setting-id="bots.endpoint.model"] input, [data-setting-id="bots.endpoint.model"] textarea') as HTMLInputElement
  expect(url, container.textContent ?? "").toBeDefined()
  expect(model, container.textContent ?? "").toBeDefined()
  await typeIn(url, "http://127.0.0.1:3425")
  await pressKey(url, "Enter")
  expect(saves).toHaveLength(1)
  expect(sent[0]?.args).toEqual({ baseUrl: "http://127.0.0.1:3425" })
  await typeIn(model, "my-model")
  await pressKey(model, "Enter")
  expect(saves).toHaveLength(1)
  expect(model.value).toBe("my-model")
  await act(async () => {
    endpoint = { baseUrl: "http://127.0.0.1:3425", model: "", keyHint: "" }
    saves[0]?.resolve(endpoint)
    await flush()
  })
  expect(saves).toHaveLength(2)
  expect(sent[1]?.args).toEqual({ model: "my-model" })
  expect(model.value).toBe("my-model")
  expect(url.value).toBe("http://127.0.0.1:3425")
  await act(async () => {
    endpoint = { baseUrl: "http://127.0.0.1:3425", model: "my-model", keyHint: "" }
    saves[1]?.resolve(endpoint)
    await flush()
  })
  expect(model.value).toBe("my-model")
  expect(url.value).toBe("http://127.0.0.1:3425")
})

test("the bot endpoint keeps a repeated earlier save behind a different one and leaves a newer key typed meanwhile", async () => {
  const saves: Array<ReturnType<typeof deferred>> = []
  let endpoint = { baseUrl: "http://127.0.0.1:3425", model: "", keyHint: "" }
  const { sent } = await show(
    (m) => <BotEndpoint client={m.client} />,
    (op) => {
      if (op === "bots.endpoint") return endpoint
      if (op === "bots.endpointSet") {
        const save = deferred()
        saves.push(save)
        return save.promise
      }
      return {}
    },
  )
  await act(async () => flush())
  const key = container.querySelector('[data-setting-id="bots.endpoint.key"] input') as HTMLInputElement
  const model = container.querySelector('[data-setting-id="bots.endpoint.model"] input, [data-setting-id="bots.endpoint.model"] textarea') as HTMLInputElement
  expect(key, container.textContent ?? "").toBeDefined()
  expect(model, container.textContent ?? "").toBeDefined()
  const blur = (el: HTMLInputElement) =>
    act(async () => {
      el.focus()
      el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }))
    })
  await typeIn(key, "secret")
  await blur(key)
  expect(saves).toHaveLength(1)
  expect(sent[0]?.args).toEqual({ token: "secret" })
  await typeIn(model, "B")
  await pressKey(model, "Enter")
  await blur(key)
  expect(saves).toHaveLength(1)
  await typeIn(key, "newer")
  await act(async () => {
    endpoint = { baseUrl: "http://127.0.0.1:3425", model: "", keyHint: "…cret" }
    saves[0]?.resolve(endpoint)
    await flush()
  })
  expect(saves).toHaveLength(2)
  expect(sent[1]?.args).toEqual({ model: "B" })
  expect(key.value).toBe("newer")
  await act(async () => {
    endpoint = { baseUrl: "http://127.0.0.1:3425", model: "B", keyHint: "…cret" }
    saves[1]?.resolve(endpoint)
    await flush()
  })
  expect(saves).toHaveLength(3)
  expect(sent[2]?.args).toEqual({ token: "secret" })
  await act(async () => {
    saves[2]?.resolve(endpoint)
    await flush()
  })
  expect(key.value).toBe("newer")
  await typeIn(key, "another")
  await blur(key)
  expect(saves).toHaveLength(4)
  await act(async () => {
    saves[3]?.resolve(endpoint)
    await flush()
  })
  expect(key.value).toBe("")
})

test("the bot endpoint drops an identical repeat while its save is pending and says why a save failed", async () => {
  const saves: Array<ReturnType<typeof deferred>> = []
  const { sent } = await show(
    (m) => <BotEndpoint client={m.client} />,
    (op) => {
      if (op === "bots.endpoint") return { baseUrl: "", model: "", keyHint: "" }
      if (op === "bots.endpointSet") {
        const save = deferred()
        saves.push(save)
        return save.promise
      }
      return {}
    },
  )
  await act(async () => flush())
  const url = container.querySelector('[data-setting-id="bots.endpoint.url"] input, [data-setting-id="bots.endpoint.url"] textarea') as HTMLInputElement
  expect(url, container.textContent ?? "").toBeDefined()
  await typeIn(url, "http://127.0.0.1:3425")
  await pressKey(url, "Enter")
  expect(saves).toHaveLength(1)
  await pressKey(url, "Enter")
  expect(sent.filter((one) => one.op === "bots.endpointSet")).toHaveLength(1)
  await act(async () => {
    saves[0]?.reject(new Error("refused"))
    await flush()
  })
  expect(toasted("refused")).toBe(false)
  expect(url.value).toBe("http://127.0.0.1:3425")
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("refused")
  await typeIn(url, "http://127.0.0.1:3426")
  expect(container.querySelector('[role="alert"]')).toBeNull()
})

test("the bot endpoint key still shows its notice when saving fails", async () => {
  const saves: Array<ReturnType<typeof deferred>> = []
  const { sent } = await show(
    (m) => <BotEndpoint client={m.client} />,
    (op) => {
      if (op === "bots.endpoint") return { baseUrl: "http://127.0.0.1:3425", model: "", keyHint: "" }
      if (op === "bots.endpointSet") {
        const save = deferred()
        saves.push(save)
        return save.promise
      }
      return {}
    },
  )
  await act(async () => flush())
  const key = container.querySelector('[data-setting-id="bots.endpoint.key"] input') as HTMLInputElement
  expect(key, container.textContent ?? "").toBeDefined()
  await typeIn(key, "secret")
  await act(async () => {
    key.focus()
    key.dispatchEvent(new FocusEvent("focusout", { bubbles: true }))
  })
  expect(saves).toHaveLength(1)
  expect(sent[0]?.args).toEqual({ token: "secret" })
  await act(async () => {
    saves[0]?.reject(new Error("refused"))
    await flush()
  })
  expect(toasted("refused")).toBe(true)
  expect(container.querySelector('[role="alert"]')).toBeNull()
})

test("removing one engine profile dots only that profile button", async () => {
  const saves: Array<ReturnType<typeof deferred>> = []
  const settings = {
    ...enginesReply(),
    engines: enginesReply().engines.map((e) =>
      e.id === "codex" ? { ...e, profilable: true, profiles: [{ name: "work" }, { name: "home" }] } : e,
    ),
  }
  await show(
    (m) => <EnginesSection model={m} />,
    (op) => {
      if (op === "engines.settings") return settings
      if (op === "bots.endpoint") return { baseUrl: "", model: "", keyHint: "" }
      if (op === "prefs.get") return { prefs: prefsStore.get().prefs }
      if (op === "engines.list") return { engines: [] }
      if (op === "engine.profile.remove") {
        const save = deferred()
        saves.push(save)
        return save.promise
      }
      return {}
    },
  )
  await act(async () => flush())
  await click(document.querySelector('[data-engine="codex"] button[aria-expanded]'))
  const work = document.querySelector<HTMLButtonElement>('button[aria-label="Remove profile work"]')
  const home = document.querySelector<HTMLButtonElement>('button[aria-label="Remove profile home"]')
  expect(work, container.textContent ?? "").toBeDefined()
  expect(home, container.textContent ?? "").toBeDefined()
  await click(work)
  expect(work?.getAttribute("aria-busy")).toBe("true")
  expect(home?.getAttribute("aria-busy")).toBeNull()
  await click(home)
  expect(saves).toHaveLength(2)
  expect(work?.getAttribute("aria-busy")).toBeNull()
  expect(home?.getAttribute("aria-busy")).toBe("true")
  await act(async () => {
    saves[1]?.resolve({})
    await flush()
  })
  expect(home?.getAttribute("aria-busy")).toBeNull()
  await act(async () => {
    saves[0]?.reject(new Error("refused"))
    await flush()
  })
  expect(work?.getAttribute("aria-busy")).toBeNull()
  expect(home?.getAttribute("aria-busy")).toBeNull()
  expect(toasted("refused")).toBe(true)
})

test("desktop snapshot toggles stay on the click and roll back with a toast on refusal", async () => {
  const snap = {
    settings: { enabled: false, modifier: "command", includeText: false, sound: false },
    permissions: { screen: "granted", accessibility: "granted" },
    available: true,
  }
  const saves: Array<ReturnType<typeof deferred>> = []
  ;(window as { roveDesktop?: unknown }).roveDesktop = {
    snapshot: {
      get: () => Promise.resolve(snap),
      set: (patch: Record<string, unknown>) => {
        const save = deferred()
        saves.push(save)
        return save.promise
      },
      openPrivacy: () => Promise.resolve(),
    },
  }
  await show(
    () => <SnapshotGroup />,
    () => ({}),
  )
  await act(async () => flush())
  const knob = document.querySelector("[role=switch]") as HTMLButtonElement
  await click(knob)
  expect(knob.getAttribute("aria-checked")).toBe("true")
  await act(async () => {
    saves[0]?.reject(new Error("refused"))
    await flush()
  })
  expect(knob.getAttribute("aria-checked")).toBe("false")
  expect(toasted("refused")).toBe(true)
})

test("update now is busy on the click and does not start twice", async () => {
  const runs: Array<ReturnType<typeof deferred>> = []
  const { client } = await show(
    (m) => <UpdateView client={m.client} />,
    (op) => {
      if (op === "update.check")
        return {
          current: "1.0.0",
          info: { current: "1.0.0", latest: "1.1.0", hasUpdate: true, channel: "latest" },
          notes: [],
        }
      if (op === "update.status") return { status: null }
      if (op === "update.run") {
        const save = deferred()
        runs.push(save)
        return save.promise
      }
      return {}
    },
  )
  await act(async () => flush())
  const update = container.querySelector('button[aria-keyshortcuts="u"]')
  expect(update, container.textContent ?? "").toBeDefined()
  await click(update)
  expect(update?.getAttribute("aria-busy")).toBe("true")
  await click(update)
  expect(runs).toHaveLength(1)
  await act(async () => {
    runs[0]?.resolve({ status: null })
    await flush()
  })
  expect(client).toBeDefined()
})

test("the first-run login fix is busy and starts one shell", async () => {
  const starts: Array<ReturnType<typeof deferred>> = []
  await show(
    (m) => <WelcomePane model={m} />,
    (op) => {
      if (op === "welcome.env") return { engines: [], signedOut: [{ id: "codex", name: "Codex" }], git: true, start: null }
      if (op === "phone.list") return { phones: [], push: null }
      if (op === "connectors.list") return { connectors: [] }
      if (op === "connectors.chat") return { connectors: [] }
      if (op === "connectors.status") return { rows: [] }
      if (op === "mcp.status") return { enabled: false, running: false, mode: "full", host: "", configuredPort: 0 }
      if (op === "task.spawn" || op === "task.openCheckout" || op === "task.openScratch" || op === "tab.new") {
        const save = deferred()
        starts.push(save)
        return save.promise
      }
      return {}
    },
  )
  await act(async () => flush())
  const fix = [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("Sign in"))
  expect(fix, container.textContent ?? "").toBeDefined()
  await click(fix)
  const again = container.querySelector("[data-field=first-run-sign-again]")
  expect(again?.getAttribute("aria-busy")).toBe("true")
  await click(again)
  expect(starts).toHaveLength(1)
})

test("pressing Enter again in the new inbox channel form while creating sends nothing more", async () => {
  const creates: Array<ReturnType<typeof deferred>> = []
  await show(
    (m) => <NewTokenDialog model={m} />,
    (op) => {
      if (op === "routine.list") return { automations: [] }
      if (op === "inbox.status") return { tokens: [], features: [] }
      if (op === "inbox.tokenAdd") {
        const save = deferred()
        creates.push(save)
        return save.promise
      }
      return {}
    },
  )
  await act(async () => flush())
  const name = container.querySelector("input") as HTMLInputElement
  await typeIn(name, "Grok Bot")
  const form = container.querySelector("form") as HTMLFormElement
  await act(async () => form.requestSubmit())
  expect(creates).toHaveLength(1)
  await act(async () => form.requestSubmit())
  expect(creates).toHaveLength(1)
})

function ModKeys({ model }: { model: AppModel }) {
  useModChords(model)
  return null
}

test("a mod chord pressed twice asks once while the first is out", async () => {
  const saves: Array<ReturnType<typeof deferred>> = []
  userKeys.set({
    ...DEFAULT_USER_KEYS,
    mods: [{ chord: "alt+1", kind: "action", target: "pane" }],
  })
  await show(
    (m) => <ModKeys model={m} />,
    (op) => {
      if (op === "plugin.chordAction") {
        const save = deferred()
        saves.push(save)
        return save.promise
      }
      return {}
    },
  )
  const fire = () =>
    act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "1", altKey: true, bubbles: true, cancelable: true }))
    })
  await fire()
  await fire()
  expect(saves).toHaveLength(1)
})

function BrowserProbe() {
  const stage = useRef<HTMLDivElement | null>(null)
  const native = useNativeBrowser({
    taskId: "t1",
    tabId: "tab-1",
    url: "https://example.test/",
    enabled: true,
    shown: false,
    stage,
    onUrlSync() {},
  })
  return native ? <BrowserOwnerSwitch owner={native.state?.owner ?? "agent"} onPick={native.setOwner} /> : <span>loading</span>
}

test("switching who controls the browser shows the pick and speaks up on refusal", async () => {
  const calls: string[] = []
  const handoff = Promise.withResolvers<unknown>()
  ;(window as { roveDesktop?: unknown }).roveDesktop = {
    browser: {
      attach: () =>
        Promise.resolve({
          id: "b1",
          panelKey: "t1:tab-1",
          taskId: "t1",
          url: "https://example.test/",
          title: "Example",
          loading: false,
          canGoBack: false,
          canGoForward: false,
          visible: false,
          active: false,
          owner: "agent",
        }),
      handoff: () => {
        calls.push("handoff")
        return handoff.promise
      },
      onState: () => () => {},
      onClosed: () => () => {},
      setVisible: () => Promise.resolve(),
      navigate: () => Promise.resolve({}),
    },
  }
  await show(
    () => <BrowserProbe />,
    () => ({}),
  )
  const me = [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Me")
  expect(me, container.textContent ?? "").toBeDefined()
  await click(me)
  expect(calls).toEqual(["handoff"])
  expect([...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Me")?.hasAttribute("data-checked")).toBe(true)
  await act(async () => {
    handoff.reject(new Error("refused"))
    await flush()
  })
  expect([...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Agent")?.hasAttribute("data-checked")).toBe(true)
  expect(toasted("refused")).toBe(true)
})

test("participant withdraw is busy on the row and sends once per queue id", async () => {
  const saves: Array<ReturnType<typeof deferred>> = []
  const { model } = await show(
    (m) => <ParticipantApp model={m} />,
    (op) => {
      if (op === "participant.view")
        return { state: "idle", rows: [{ id: "q1", from: "me", text: "hello there", at: 1 }] }
      if (op === "participant.takeBack") {
        const save = deferred()
        saves.push(save)
        return save.promise
      }
      if (op === "task.transcript") return { frames: [] }
      if (op === "task.view") return {}
      if (op === "task.tabs") return { tabs: [] }
      return {}
    },
    (m) => {
      m.client.conn.set({
        state: "open",
        hello: {
          name: "Host",
          participant: {
            id: "p1",
            taskId: "t1",
            name: "Guest",
            title: "Session",
            expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
          },
        },
        failures: 0,
      } as never)
    },
  )
  const remove = container.querySelector('[data-participant-queue] button:last-of-type') as HTMLButtonElement
  expect(remove, container.textContent ?? "").toBeDefined()
  await click(remove)
  expect(saves).toHaveLength(1)
  expect(remove.getAttribute("aria-busy")).toBe("true")
  await click(remove)
  expect(saves).toHaveLength(1)
  expect(model).toBeDefined()
})

test("the bot keep role button is busy and saves once", async () => {
  const saves: Array<ReturnType<typeof deferred>> = []
  const { model } = await show(
    (m) => <OpenBot model={m} />,
    (op) => {
      if (op === "bots.roles") return { roles: [] }
      if (op === "engines.list") return { engines: [] }
      if (op === "bots.roleSave") {
        const save = deferred()
        saves.push(save)
        return save.promise
      }
      return {}
    },
  )
  await act(async () => flush())
  const name = container.querySelector("input[aria-label]") as HTMLInputElement
  const purpose = container.querySelector("textarea") as HTMLTextAreaElement
  expect(name, container.textContent ?? "").toBeDefined()
  expect(purpose, container.textContent ?? "").toBeDefined()
  await typeIn(name, "Helper")
  await typeIn(purpose, "Helps with reviews")
  const keep = button("Save as my role")
  expect(keep, container.textContent ?? "").toBeDefined()
  await click(keep)
  expect(keep?.getAttribute("aria-busy")).toBe("true")
  await click(keep)
  expect(saves).toHaveLength(1)
  expect(model).toBeDefined()
})
