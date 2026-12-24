import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { DamagedFile, type OpenManifest, keepOnly, openFiles } from "../src/relay/open/files.ts"
import { faceKey, faceRule, splitFaces } from "../src/relay/open/late-fonts.ts"
import { FILES, forgetPairingCaches, pairingCache } from "../src/relay/relay-cache.ts"
import type { ClientCache } from "../src/relay/relay-cache.ts"

const SCRIPT = "/relay-client/assets/index-a.js"
const CSS = "/relay-client/assets/index-a.css"
const FONT = "/assets/font-a.woff2"
const enc = new TextEncoder()
const gzip = (bytes: Uint8Array) => Bun.gzipSync(bytes as Uint8Array<ArrayBuffer>)
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes)
const code = enc.encode(`console.log("rove")\n`.repeat(400))
const font = crypto.getRandomValues(new Uint8Array(60_000))
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex")
const manifest: OpenManifest = {
  script: SCRIPT,
  css: CSS,
  files: {
    [SCRIPT]: [code.byteLength, sha(code)],
    [CSS]: [3, sha(enc.encode("a{}"))],
    [FONT]: [font.byteLength, sha(font)],
  },
}

function memoryCache() {
  const kept = new Map<string, Uint8Array>()
  const cache = {
    match: async (key: string) => (kept.has(key) ? new Response(kept.get(key) as BodyInit) : undefined),
    put: async (key: string, res: Response) => void kept.set(key, new Uint8Array(await res.arrayBuffer())),
    keys: async () => [...kept.keys()].map((k) => new Request(`http://relay${k}`)),
    delete: async (key: Request | string) => kept.delete(typeof key === "string" ? key : new URL(key.url).pathname),
  } as unknown as ClientCache
  return { cache, kept }
}

type Answer = (path: string, range: string | null) => Uint8Array | Response
function open(answers: Answer[], more: { unpacks?: boolean; cache?: ClientCache; files?: OpenManifest } = {}) {
  const asked: string[] = []
  const fetch = async (path: string, init?: RequestInit) => {
    const range = new Headers(init?.headers).get("range")
    const answer = answers[Math.min(asked.length, answers.length - 1)] as Answer
    asked.push(path)
    const body = answer(path, range)
    return body instanceof Response ? body : new Response(body as BodyInit, { status: range ? 206 : 200 })
  }
  const files = openFiles({
    transport: { fetch },
    cache: more.cache ?? null,
    manifest: more.files ?? manifest,
    unpacks: more.unpacks,
    wait: async () => {},
  })
  return { files, asked }
}

const good: Answer = () => gzip(code)
const flipped = (bytes: Uint8Array) => {
  const copy = new Uint8Array(bytes)
  copy[100] = (copy[100] ?? 0) ^ 1
  return copy
}
const BAD: Readonly<Record<string, Answer>> = {
  "one changed byte": () => gzip(flipped(code)),
  "more than the stated size": () => gzip(new Uint8Array([...code, ...code])),
  "a cut-off file": () => gzip(code).slice(0, -30),
  "something that is not gzip": () => enc.encode("<!doctype html>"),
}

for (const [what, bad] of Object.entries(BAD)) {
  test(`${what} is fetched once more, and refused if it comes again`, async () => {
    const once = open([bad, good])
    expect(await once.files.whole(SCRIPT)).toEqual(code)
    expect(once.asked).toHaveLength(2)
    const twice = open([bad])
    await expect(twice.files.whole(SCRIPT)).rejects.toBeInstanceOf(DamagedFile)
    expect(twice.asked).toHaveLength(2)
  })
}

test("unpacking stops at the stated size instead of reading all of it", async () => {
  const bomb = gzip(new Uint8Array(64 * 1024 * 1024))
  const before = process.memoryUsage().arrayBuffers
  await expect(open([() => bomb]).files.whole(SCRIPT)).rejects.toBeInstanceOf(DamagedFile)
  expect(process.memoryUsage().arrayBuffers - before).toBeLessThan(32 * 1024 * 1024)
})

test("a kept file is checked too: a changed one is dropped, fetched again and kept", async () => {
  const { cache, kept } = memoryCache()
  await open([good], { cache }).files.whole(SCRIPT)
  const key = `/packed${SCRIPT}.gz`
  const fine = open([good], { cache })
  expect(await fine.files.whole(SCRIPT)).toEqual(code)
  expect(fine.asked).toEqual([])
  kept.set(key, gzip(flipped(code)))
  const changed = open([good], { cache })
  expect(await changed.files.whole(SCRIPT)).toEqual(code)
  expect(changed.asked).toEqual([key])
  expect(kept.get(key)).toEqual(gzip(code))
  kept.set(key, gzip(flipped(code)))
  await expect(open([BAD["one changed byte"] as Answer], { cache }).files.whole(SCRIPT)).rejects.toBeInstanceOf(
    DamagedFile,
  )
  expect(kept.has(key)).toBe(false)
})

test("a browser that cannot unpack takes the plain file, checked the same way", async () => {
  const plain = open([() => code], { unpacks: false })
  expect(await plain.files.whole(SCRIPT)).toEqual(code)
  expect(plain.asked).toEqual([`/packed${SCRIPT}`])
  await expect(open([() => flipped(code)], { unpacks: false }).files.whole(SCRIPT)).rejects.toBeInstanceOf(DamagedFile)
})

test("a late file comes one part at a time, the smaller file first, and is checked", async () => {
  const small = enc.encode("small".repeat(20))
  const files = {
    ...manifest,
    files: { ...manifest.files, "/assets/small.woff2": [small.byteLength, sha(small)] as const },
  }
  let atOnce = 0
  let most = 0
  const part = async (path: string, init?: RequestInit) => {
    most = Math.max(most, ++atOnce)
    await Bun.sleep(1)
    atOnce--
    const [, from, to] = /bytes=(\d+)-(\d+)/.exec(new Headers(init?.headers).get("range") ?? "") ?? []
    const all = path.includes("small") ? small : font
    order.push(path)
    return new Response(all.subarray(Number(from), Number(to) + 1) as BodyInit, { status: 206 })
  }
  const order: string[] = []
  const late = openFiles({ transport: { fetch: part }, cache: null, manifest: files })
  const [a, b] = await Promise.all([late.slowly(FONT), late.slowly("/assets/small.woff2")])
  expect(a).toEqual(font)
  expect(text(b)).toBe(text(small))
  expect(most).toBe(1)
  expect(order.indexOf("/packed/assets/small.woff2")).toBeLessThan(order.lastIndexOf(`/packed${FONT}`))
})

const html = () => new Response("<!doctype html>", { headers: { "content-type": "text/html" } })
test("a bridge from before the update still opens the new page, with the plain files checked the same way", async () => {
  const older: Answer = (path) => (path.startsWith("/packed") ? html() : path === FONT ? font : code)
  const { cache, kept } = memoryCache()
  const { files, asked } = open([older], { cache })
  expect(await files.whole(SCRIPT)).toEqual(code)
  expect(await files.slowly(FONT)).toEqual(font)
  expect(asked).toEqual([`/packed${SCRIPT}.gz`, SCRIPT, `/packed${FONT}`, FONT])
  expect(await open([older], { cache }).files.whole(SCRIPT)).toEqual(code)
  expect(kept.size).toBe(2)
  const wrong = open([(path) => (path.startsWith("/packed") ? html() : flipped(code))])
  await expect(wrong.files.whole(SCRIPT)).rejects.toBeInstanceOf(DamagedFile)
})

test("a kept file that cannot be read is fetched again", async () => {
  const { cache } = memoryCache()
  const broken = { ...cache, match: async () => ({ arrayBuffer: () => Promise.reject(new Error("unreadable")) }) }
  const { files, asked } = open([good], { cache: broken as unknown as ClientCache })
  expect(await files.whole(SCRIPT)).toEqual(code)
  expect(asked).toHaveLength(1)
})

test("a lost connection keeps the parts already here; a file that is gone fails at once", async () => {
  let lost = 6
  const ranges: string[] = []
  const fetch: Answer = (path, range) => {
    if (path.includes("gone")) return new Response("", { status: 404 })
    const [, from, to] = /(\d+)-(\d+)/.exec(range ?? "") ?? []
    if (Number(from) > 0 && lost-- > 0) throw new Error("not connected")
    ranges.push(from as string)
    return font.slice(Number(from), Number(to) + 1)
  }
  const gone = "/assets/gone.woff2"
  const { files, asked } = open([fetch], { files: { ...manifest, files: { ...manifest.files, [gone]: [9, ""] } } })
  await expect(files.slowly(gone)).rejects.toThrow("404")
  expect(asked).toHaveLength(1)
  expect(await files.slowly(FONT)).toEqual(font)
  expect(new Set(ranges).size).toBe(ranges.length)
})

test("small files do not make the next part of a large one bigger", async () => {
  const tiny = Object.fromEntries(
    Array.from({ length: 8 }, (_, i) => [`/assets/t${i}.png`, [9, sha(font.slice(0, 9))]]),
  )
  let most = 0
  const fetch: Answer = (_, range) => {
    const [, from, to] = /(\d+)-(\d+)/.exec(range ?? "") ?? []
    most = Math.max(most, Number(to) - Number(from) + 1)
    return font.slice(Number(from), Number(to) + 1)
  }
  const { files } = open([fetch], { files: { ...manifest, files: { ...manifest.files, ...tiny } } as OpenManifest })
  for (const path of Object.keys(tiny)) await files.slowly(path)
  await files.slowly(FONT)
  expect(most).toBeLessThanOrEqual(32 * 1024)
})

test("an older version's files are dropped, and forgetting a computer drops its files only", async () => {
  const { cache, kept } = memoryCache()
  kept.set("/packed/assets/old.woff2", font)
  kept.set(`/packed${FONT}`, font)
  await keepOnly(cache, open([good]).files.keys)
  expect([...kept.keys()]).toEqual([`/packed${FONT}`])
  const names = new Set<string>()
  const was = globalThis.caches
  Object.assign(globalThis, {
    caches: { open: async (n: string) => names.add(n) && cache, delete: async (n: string) => names.delete(n) },
  })
  try {
    for (const c of ["one", "two"]) await Promise.all([pairingCache(c), pairingCache(c, FILES)])
    expect(names.size).toBe(4)
    await forgetPairingCaches("one")
    expect(names.size).toBe(2)
    await forgetPairingCaches("two")
    expect(names.size).toBe(0)
  } finally {
    Object.assign(globalThis, { caches: was })
  }
})

test("font rules wait without a file, icons stay blank, and a rule is found again however the browser spells it", () => {
  const css = `a{}@font-face{font-family:JetBrains Mono;font-weight:400;src:url(/assets/j.woff2) format("woff2")}@font-face{font-family:"Rove Nerd Symbols";src:url(/assets/n.woff2)format("woff2")}`
  const { rest, faces } = splitFaces(css)
  expect(rest).toBe("a{}")
  expect(faces.map((f) => [f.path, f.symbols])).toEqual([
    ["/assets/j.woff2", false],
    ["/assets/n.woff2", true],
  ])
  expect(faceRule(faces[0]!)).toContain('src:local("')
  expect(faceRule(faces[0]!)).not.toContain("format(")
  expect(faceRule(faces[1]!)).toContain("data:font/woff2")
  expect(faceRule(faces[0]!, "blob:x")).toContain('url("blob:x")')
  expect(faceKey('"A B"', "normal", "", "U+0000-00FF, u+4??")).toBe(faceKey("a b", "400", "normal", "U+0-FF,U+400-4FF"))
})
