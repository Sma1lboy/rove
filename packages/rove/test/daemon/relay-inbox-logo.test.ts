import { existsSync, mkdtempSync, readFileSync, readdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { deflateSync } from "node:zlib"
import { logoDir } from "@sma1lboy/rove-daemon/daemon/stores/inbox/inbox-logos.ts"
import { defaultInboxMessagesPath } from "@sma1lboy/rove-daemon/daemon/stores/inbox/relay-inbox.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { type Made, box } from "./relay-inbox-box.ts"

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc = (b: Buffer) => {
  let c = 0xffffffff
  for (const x of b) c = (CRC[(c ^ x) & 0xff] as number) ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const chunk = (type: string, data: Buffer) => {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data])
  const out = Buffer.alloc(12 + data.length)
  out.writeUInt32BE(data.length, 0)
  body.copy(out, 4)
  out.writeUInt32BE(crc(body), 8 + data.length)
  return out
}
function png(side: number, extra: Buffer[] = [], idat?: Buffer): Buffer {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(side, 0)
  ihdr.writeUInt32BE(side, 4)
  ihdr.set([8, 6, 0, 0, 0], 8)
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(side * 4, 0x80)])
  const pixels = deflateSync(Buffer.concat(Array.from({ length: side }, () => row)))
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    ...extra,
    chunk("IDAT", idat ?? pixels),
    chunk("IEND", Buffer.alloc(0)),
  ])
}
const url = (b: Buffer, type = "image/png") => `data:${type};base64,${b.toString("base64")}`
const LEAK = "/Users/someone/private/logo-source.psd"

describe("a channel's own logo", () => {
  const home = process.env.ROVE_HOME_DIR
  beforeEach(() => {
    process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-inbox-logo-"))
  })
  afterEach(() => {
    process.env.ROVE_HOME_DIR = home
  })

  it("is stored once by content, cleaned of metadata, and each message keeps the picture it came with", async () => {
    const b = await box()
    const made = await b.call<Made & { icon?: string }>("inbox.tokenAdd", {
      name: "logo_demo",
      logo: url(png(64, [chunk("tEXt", Buffer.from(`Source\0${LEAK}`, "latin1"))])),
    })
    const [row] = (await b.status()).tokens as unknown as { icon: string; createdAt: string; name: string }[]
    expect(row?.icon).toMatch(/^logo:[0-9a-f]{64}$/)
    const { image } = await b.call<{ image: string }>("inbox.logo", { hash: row!.icon.slice(5) })
    const stored = Buffer.from(image.split(",")[1] as string, "base64")
    expect(stored.subarray(0, 8)).toEqual(png(64).subarray(0, 8))
    expect(stored.toString("latin1")).not.toContain(LEAK)
    expect(stored.toString("latin1")).not.toContain("tEXt")

    expect((await b.send(made.token, made.recipient, "first")).status).toBe(202)
    const seen = { createdAt: row!.createdAt, name: row!.name, icon: row!.icon }
    await b.call("inbox.tokenEdit", { id: made.id, icon: "bell", expect: seen })
    await expect(b.call("inbox.tokenEdit", { id: made.id, logo: url(png(32)), expect: seen })).rejects.toMatchObject({
      name: "STALE",
    })
    expect((await b.send(made.token, made.recipient, "second")).status).toBe(202)
    const kept = JSON.parse(readFileSync(defaultInboxMessagesPath(), "utf8")) as { text: string; icon?: string }[]
    expect(kept.map((m) => [m.text, m.icon]).sort()).toEqual([
      ["first", row!.icon],
      ["second", "bell"],
    ])
    expect(JSON.stringify(kept)).not.toContain("base64")

    await b.call("inbox.tokenEdit", { id: "logo_demo", logo: url(png(64)) })
    await b.call("inbox.tokenEdit", { id: "logo_demo", icon: null })
    expect(((await b.status()).tokens[0] as unknown as { icon: string | null }).icon).toBeNull()
  })

  it("refuses anything but a small clean PNG, and serves no file by a made-up name", async () => {
    const b = await box()
    const svg = `<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`
    for (const logo of [
      url(Buffer.from(svg), "image/svg+xml"),
      url(Buffer.from(svg)),
      url(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), "image/jpeg"),
      "https://example.com/logo.png",
      url(png(8)),
      url(png(600)),
      url(png(64).subarray(0, 60)),
      url(png(32, [], Buffer.alloc(0))),
      url(png(32, [], deflateSync(Buffer.alloc(10)))),
      url(png(32, [], Buffer.from("not zlib at all"))),
      url(png(32, [chunk("IHDR", png(32).subarray(16, 29))])),
      url(Buffer.concat([png(32).subarray(0, 40), Buffer.from([0, 0, 0, 0]), png(32).subarray(44)])),
    ])
      await expect(b.call("inbox.tokenAdd", { name: "bad_logo_demo", logo })).rejects.toMatchObject({
        name: "BAD_LOGO",
      })
    await expect(
      b.call("inbox.tokenAdd", { name: "bad_logo_demo", icon: "bell", logo: url(png(32)) }),
    ).rejects.toMatchObject({ name: "BAD_ARGS" })
    await expect(b.call("inbox.tokenAdd", { name: "bad_logo_demo", icon: "logo:abc" })).rejects.toMatchObject({
      name: "BAD_ICON",
    })
    for (const hash of ["0".repeat(64), "../inbox", "/etc/passwd"])
      await expect(b.call("inbox.logo", { hash })).rejects.toMatchObject({ name: "LOGO_NOT_FOUND" })
    expect((await b.status()).tokens).toEqual([])
    expect(existsSync(logoDir())).toBe(false)
  })

  it("a refused edit keeps the channel's picture and leaves no file behind", async () => {
    const b = await box()
    await b.call("inbox.tokenAdd", { name: "kept_demo", logo: url(png(48)) })
    await b.call("inbox.tokenAdd", { name: "other_demo" })
    const before = ((await b.status()).tokens[0] as unknown as { icon: string }).icon
    const stale = { createdAt: "2000-01-01T00:00:00.000Z", name: "kept_demo" }
    await expect(
      b.call("inbox.tokenEdit", { id: "kept_demo", logo: url(png(40)), expect: stale }),
    ).rejects.toMatchObject({
      name: "STALE",
    })
    await expect(
      b.call("inbox.tokenEdit", { id: "kept_demo", logo: url(png(32, [], Buffer.alloc(0))) }),
    ).rejects.toMatchObject({
      name: "BAD_LOGO",
    })
    await expect(
      b.call("inbox.tokenEdit", { id: "kept_demo", name: "other_demo", logo: url(png(36)) }),
    ).rejects.toMatchObject({
      name: "NAME_TAKEN",
    })
    await expect(b.call("inbox.tokenAdd", { name: "other_demo", logo: url(png(44)) })).rejects.toMatchObject({
      name: "NAME_TAKEN",
    })
    expect(((await b.status()).tokens[0] as unknown as { icon: string }).icon).toBe(before)
    expect(readdirSync(logoDir())).toEqual([`${before.slice(5)}.png`])
  })
})
