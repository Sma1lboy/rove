import { afterAll, beforeEach, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { computerOfLink } from "../src/machines/linked-computer.ts"

const memory = () => {
  const kept = new Map<string, string>()
  return {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  }
}
const FAKED = ["window", "history", "localStorage", "sessionStorage"] as const
const real = FAKED.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const)
const fake = (name: (typeof FAKED)[number], value: unknown) =>
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
afterAll(() => {
  for (const [name, was] of real) {
    if (was) Object.defineProperty(globalThis, name, was)
    else Reflect.deleteProperty(globalThis, name)
  }
})

const server = "https://relay.example"
const mac = { server, code: "mac", token: "t1" }
const pc = { server, code: "pc", token: "t2" }
const on = (code: string) => createHash("sha256").update(code).digest("hex").slice(0, 12)
const use = (code: string) => localStorage.setItem("rove.relay", JSON.stringify({ server, code }))
let reloads = 0

function visit(search: string): void {
  const location = { href: `${server}/${search}`, reload: () => void reloads++ }
  fake("window", { location })
  fake("history", {
    replaceState: (_: unknown, __: string, to: string) => {
      location.href = server + to
    },
  })
}

beforeEach(() => {
  reloads = 0
  fake("localStorage", memory())
  fake("sessionStorage", memory())
  use(pc.code)
  localStorage.setItem("rove.relay.computers", JSON.stringify([mac, pc]))
})

test("a link to another saved computer moves there once, with its address kept", () => {
  const search = `?space=local.board%2Fboard&on=${on(mac.code)}`
  visit(search)
  expect(computerOfLink(true)).toBe("switching")
  expect(reloads).toBe(1)
  expect(window.location.href).toBe(`${server}/${search}`)
  expect(localStorage.getItem("rove.bridge.token")).toBe(mac.token)
  expect(computerOfLink(true)).toBe("here")
  expect(reloads).toBe(1)
})

test("it does not go back and forth when the move did not hold", () => {
  visit(`?space=a%2Fb&on=${on(mac.code)}`)
  expect(computerOfLink(true)).toBe("switching")
  use(pc.code)
  expect(computerOfLink(true)).toBe("unknown")
  expect(reloads).toBe(1)
})

test("a computer this device never paired with is unknown, and nothing moves", () => {
  visit(`?space=a%2Fb&on=${on("else")}`)
  expect(computerOfLink(true)).toBe("unknown")
  expect(reloads).toBe(0)
})

test("without a computer in the link, or off the relay, the page opens as before", () => {
  visit("?space=a%2Fb")
  expect(computerOfLink(true)).toBe("here")
  visit(`?space=a%2Fb&on=${on(mac.code)}`)
  expect(computerOfLink(false)).toBe("here")
  localStorage.removeItem("rove.relay")
  expect(computerOfLink(true)).toBe("here")
  expect(reloads).toBe(0)
})
