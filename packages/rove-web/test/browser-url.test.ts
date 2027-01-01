import { describe, expect, test } from "bun:test"
import {
  type Proxies,
  canFrame,
  elidePath,
  frameNote,
  isLoopbackHost,
  normalizePath,
  normalizeUrl,
} from "../src/browser/browser-url.ts"

const local = { origin: "http://127.0.0.1:7961", hostname: "127.0.0.1" }
const remote = { origin: "https://rove.example.com", hostname: "rove.example.com" }

describe("normalizeUrl", () => {
  test("a bare local address means http, anything else bare means https", () => {
    expect(normalizeUrl("localhost:3000")).toBe("http://localhost:3000/")
    expect(normalizeUrl("127.0.0.1:5173/app?x=1")).toBe("http://127.0.0.1:5173/app?x=1")
    expect(normalizeUrl("[::1]:8080")).toBe("http://localhost:8080/")
    expect(normalizeUrl("192.168.1.20:8080")).toBe("http://192.168.1.20:8080/")
    expect(normalizeUrl("nas.local/photos")).toBe("http://nas.local/photos")
    expect(normalizeUrl("treefrog:8080", "Treefrog.lan")).toBe("http://treefrog:8080/")
    expect(normalizeUrl("treefrog:8080")).toBe("https://treefrog:8080/")
    expect(normalizeUrl("8.8.8.8:8080")).toBe("https://8.8.8.8:8080/")
    expect(normalizeUrl("example.com/docs")).toBe("https://example.com/docs")
    expect(normalizeUrl("  https://example.com  ")).toBe("https://example.com/")
  })

  test.each([
    "",
    "   ",
    "javascript:alert(1)",
    "data:text/html,hi",
    "file:///etc/passwd",
    "blob:abc",
    "a b",
    "http://",
  ])("other schemes, blanks and junk are refused: %p", (bad) => {
    expect(normalizeUrl(bad)).toBeNull()
  })
})

describe("normalizePath", () => {
  const root = "/work/app"
  test("a path under the task's directory is that file, however it is written", () => {
    expect(normalizePath("/work/app/docs/a b.md", root)).toBe("file:docs/a b.md")
    expect(normalizePath("file:///work/app/src/a.ts", `${root}/`)).toBe("file:src/a.ts")
    expect(normalizePath("./src/a.ts", undefined)).toBe("file:src/a.ts")
  })

  test("a file anywhere else keeps its whole path; a web address is not a path", () => {
    expect(normalizePath("/etc/hosts", root)).toBe("file:/etc/hosts")
    expect(normalizePath("/work/application/a.ts", root)).toBe("file:/work/application/a.ts")
    expect(normalizePath("/work/app/../other/./b.ts", root)).toBe("file:/work/other/b.ts")
    expect(normalizePath("../app/a.ts", root)).toBe("file:a.ts")
    expect(normalizePath("/work/app/a.ts", undefined)).toBe("file:/work/app/a.ts")
    expect(normalizePath("//cdn.example.com/x", root)).toBeNull()
    expect(normalizePath("localhost:3000", root)).toBeNull()
    expect(normalizePath("example.com/docs", root)).toBeNull()
  })
})

describe("canFrame", () => {
  test("https is framed from anywhere", () => {
    expect(canFrame("https://example.com/", local)).toBe("yes")
    expect(canFrame("https://example.com/", remote)).toBe("yes")
  })

  test("a loopback address is the Rove machine's server: framed only by a page on that machine", () => {
    expect(canFrame("http://localhost:3000/", local)).toBe("yes")
    expect(canFrame("http://127.0.0.1:7962/", local)).toBe("yes")
    expect(canFrame("http://localhost:3000/", remote)).toBe("remote")
    expect(canFrame("https://localhost:8443/", remote)).toBe("remote")
    expect(canFrame("http://example.com/", local)).toBe("unreachable")
  })

  test("the bridge's word on where the page is beats the page's own address", () => {
    expect(canFrame("http://localhost:3000/", remote, true)).toBe("yes")
    expect(canFrame("http://localhost:3000/", local, false)).toBe("remote")
  })

  test("an app under another name for this computer goes through the bridge, or its sign-in cookie is lost", () => {
    const at = (rove: string, url: string) =>
      canFrame(url, { origin: `http://${rove}:7961`, hostname: rove }, true, false, { ports: true })
    expect(at("127.0.0.1", "http://localhost:3000/")).toBe("proxy")
    expect(at("localhost", "http://127.0.0.1:3000/")).toBe("proxy")
    expect(at("localhost", "http://localhost:3000/")).toBe("yes")
    expect(canFrame("http://localhost:3000/", local, true, false, { ports: true, direct: true })).toBe("yes")
    expect(at("127.0.0.1", "http://127.0.0.1:3000/")).toBe("yes")
  })

  test("the page's own origin is never framed", () => {
    expect(canFrame("http://127.0.0.1:7961/x", local)).toBe("self")
    expect(canFrame("https://rove.example.com/", remote)).toBe("self")
  })

  test("what the bridge can open for a page elsewhere goes through it, and nothing else does", () => {
    const seen = (url: string, proxies: Proxies, here = false) =>
      canFrame(url, here ? local : remote, here, false, { own: "Treefrog.lan", ...proxies })
    const [older, now] = [{ ports: true }, { ports: true, lan: true }]
    expect(seen("http://localhost:3430/", older)).toBe("proxy")
    expect(seen("http://127.0.0.1:5173/app", older)).toBe("proxy")
    expect(seen("http://127.0.0.1:3430/", now, true)).toBe("yes")
    expect(seen("https://localhost:8443/", older)).toBe("remote")
    expect(seen("http://192.168.1.20:8080/", older)).toBe("unreachable")
    for (const here of [false, true])
      for (const url of [
        "https://localhost:8443/",
        "http://192.168.1.20:8080/",
        "https://10.0.0.5/",
        "http://172.31.0.9/",
        "http://nas.local/",
        "http://treefrog:8080/",
        "http://treefrog.lan/",
        "http://3232235796:8080/",
      ])
        expect(seen(url, now, here), url).toBe("proxy")
    for (const url of [
      "http://example.com/",
      "http://8.8.8.8/",
      "http://169.254.169.254/latest",
      "http://172.32.0.1/",
      "http://100.64.0.1/",
      "http://[fe80::1]/",
      "http://[::ffff:192.168.1.20]/",
      "http://nas.local.example.com/",
      "http://otherhost:8080/",
    ])
      expect(seen(url, now), url).toBe("unreachable")
    expect(seen("https://treefrog.lan/", now)).toBe("yes")
  })
})

describe("frameNote", () => {
  const open = { reachable: true, frameable: true }

  test("a site that forbids framing, or cannot be reached, gets a note naming it; one that allows it none", () => {
    const url = "https://github.com/x"
    expect(frameNote(url, "yes", { reachable: true, frameable: false, reason: "X-Frame-Options: DENY" })).toEqual({
      key: "refuses",
      host: "github.com",
    })
    expect(frameNote(url, "yes", { reachable: false, frameable: false })).toEqual({
      key: "unreachable",
      host: "github.com",
    })
    expect(frameNote(url, "yes", open)).toBeNull()
  })

  test("a bridge that could not probe leaves the page to the browser", () => {
    expect(frameNote("https://example.com/", "yes", null)).toBeNull()
  })

  test("the address rules speak first, whatever a probe says", () => {
    expect(frameNote("http://localhost:3000/", "remote", open)).toEqual({ key: "remote", host: "localhost:3000" })
    expect(frameNote("http://example.com/", "unreachable", open)?.key).toBe("noFrame")
    expect(frameNote("https://rove.example.com/", "self", null)?.key).toBe("self")
  })
})

describe("isLoopbackHost", () => {
  test("covers localhost, 127/8 and ::1 only", () => {
    expect(isLoopbackHost("localhost")).toBe(true)
    expect(isLoopbackHost("app.localhost")).toBe(true)
    expect(isLoopbackHost("127.9.9.9")).toBe(true)
    expect(isLoopbackHost("[::1]")).toBe(true)
    expect(isLoopbackHost("128.0.0.1")).toBe(false)
    expect(isLoopbackHost("localhost.evil.com")).toBe(false)
  })
})

describe("elidePath", () => {
  const fits = (n: number) => (s: string) => s.length <= n
  test("drops leading folders whole and keeps the file name", () => {
    expect(elidePath("/tmp/w/src/middleware/rate/limiter.ts", fits(99))).toBe("/tmp/w/src/middleware/rate/limiter.ts")
    expect(elidePath("/tmp/w/src/middleware/rate/limiter.ts", fits(18))).toBe("…/rate/limiter.ts")
    expect(elidePath("/tmp/w/src/middleware/rate/limiter.ts", fits(3))).toBe("…/limiter.ts")
  })
})
