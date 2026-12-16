import { createHash } from "node:crypto"
import { mkdir, readFile, stat, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { inflateSync } from "node:zlib"
import { ROVE_STATE_DIR_BASENAME, readRoveHomeDirEnv } from "../../../compat-env.ts"

export const LOGO_MAX_BYTES = 256 * 1024
export const LOGO_MIN_SIDE = 16
export const LOGO_MAX_SIDE = 512

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const KEPT = new Set(["IHDR", "PLTE", "tRNS", "IDAT", "IEND"])

export const logoDir = (homeDir = readRoveHomeDirEnv() ?? homedir()): string =>
  join(homeDir, ROVE_STATE_DIR_BASENAME, "bridge", "inbox-logos")

const DEPTHS: Record<number, { channels: number; depths: readonly number[] }> = {
  0: { channels: 1, depths: [1, 2, 4, 8, 16] },
  2: { channels: 3, depths: [8, 16] },
  3: { channels: 1, depths: [1, 2, 4, 8] },
  4: { channels: 2, depths: [8, 16] },
  6: { channels: 4, depths: [8, 16] },
}

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (bytes: Buffer): number => {
  let c = 0xffffffff
  for (const x of bytes) c = (CRC[(c ^ x) & 0xff] as number) ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

export function cleanPng(bytes: Buffer): Buffer | string {
  if (bytes.byteLength > LOGO_MAX_BYTES) return `a logo is at most ${LOGO_MAX_BYTES / 1024} KB`
  if (bytes.byteLength < 8 + 25 + 12 || !bytes.subarray(0, 8).equals(SIGNATURE)) return "a logo must be a PNG image"
  const kept: Buffer[] = [SIGNATURE]
  const data: Buffer[] = []
  let header: { width: number; height: number; depth: number; color: number } | null = null
  let palette = false
  let at = 8
  for (;;) {
    if (at + 12 > bytes.byteLength) return "the PNG is cut short"
    const length = bytes.readUInt32BE(at)
    const type = bytes.toString("latin1", at + 4, at + 8)
    const end = at + 12 + length
    if (end > bytes.byteLength) return "the PNG is cut short"
    if (crc32(bytes.subarray(at + 4, end - 4)) !== bytes.readUInt32BE(end - 4)) return "the PNG is damaged"
    if ((at === 8) !== (type === "IHDR")) return "the PNG is damaged"
    if (type === "IHDR") {
      if (length !== 13) return "the PNG is damaged"
      header = {
        width: bytes.readUInt32BE(at + 8),
        height: bytes.readUInt32BE(at + 12),
        depth: bytes[at + 16] as number,
        color: bytes[at + 17] as number,
      }
      const { width, height } = header
      if ([width, height].some((side) => side < LOGO_MIN_SIDE || side > LOGO_MAX_SIDE))
        return `a logo is ${LOGO_MIN_SIDE}-${LOGO_MAX_SIDE} pixels on each side (this one is ${width}×${height})`
      if (!DEPTHS[header.color]?.depths.includes(header.depth)) return "the PNG is damaged"
      if (bytes[at + 18] !== 0 || bytes[at + 19] !== 0) return "the PNG is damaged"
      if (bytes[at + 20] !== 0) return "save the logo without interlacing"
    }
    if (type === "PLTE") palette = true
    if (type === "IDAT") data.push(bytes.subarray(at + 8, end - 4))
    if (KEPT.has(type)) kept.push(bytes.subarray(at, end))
    at = end
    if (type === "IEND") break
  }
  if (!header || data.length === 0 || (header.color === 3 && !palette)) return "the PNG is damaged"
  const row = Math.ceil((header.width * header.depth * (DEPTHS[header.color] as { channels: number }).channels) / 8)
  const want = header.height * (row + 1)
  let pixels: Buffer
  try {
    pixels = inflateSync(Buffer.concat(data), { maxOutputLength: want + 1 })
  } catch {
    return "the PNG is damaged"
  }
  if (pixels.byteLength !== want) return "the PNG is damaged"
  for (let y = 0; y < header.height; y++) if ((pixels[y * (row + 1)] as number) > 4) return "the PNG is damaged"
  return Buffer.concat(kept)
}

export interface Logo {
  readonly icon: string
  readonly png: Buffer
}

export function readLogoUrl(dataUrl: string): Logo {
  const match = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl)
  if (!match?.[1] || match[1].length > Math.ceil(LOGO_MAX_BYTES / 3) * 4 + 4)
    throw new LogoError("a logo is a PNG, sent as data:image/png;base64,…, at most 256 KB")
  const png = cleanPng(Buffer.from(match[1], "base64"))
  if (typeof png === "string") throw new LogoError(png)
  return { icon: `logo:${createHash("sha256").update(png).digest("hex")}`, png }
}

export async function writeLogo(logo: Logo, dir = logoDir()): Promise<void> {
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const path = join(dir, `${logo.icon.slice(5)}.png`)
  if (!(await stat(path).catch(() => null))) await writeFile(path, logo.png, { mode: 0o600 })
}

export async function readLogo(hash: string, dir = logoDir()): Promise<string | null> {
  if (!/^[0-9a-f]{64}$/.test(hash)) return null
  const png = await readFile(join(dir, `${hash}.png`)).catch(() => null)
  return png ? `data:image/png;base64,${png.toString("base64")}` : null
}

export class LogoError extends Error {
  override name = "BAD_LOGO"
}
