import { existsSync, mkdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, delimiter, extname, isAbsolute, join, resolve } from "node:path"
import pulseAssetRaw from "@sma1lboy/rove-client/assets/pulse.wav" with { type: "file" }
import { persistedSoundVolume } from "@sma1lboy/rove-core/state/prefs/sound-volume.ts"
import { scaleWavVolume } from "./wav-volume"

const pulseAsset = isAbsolute(pulseAssetRaw) ? pulseAssetRaw : resolve(import.meta.dir, pulseAssetRaw)

const DIR = join(tmpdir(), "rove-sfx")

const PLAYERS = [
  "ffplay",
  "mpv",
  "mpg123",
  "mpg321",
  "mplayer",
  "afplay",
  "play",
  "omxplayer",
  "aplay",
  "cmdmp3",
  "cvlc",
  "powershell.exe",
] as const

type Player = (typeof PLAYERS)[number]

function args(player: Player, file: string): string[] {
  if (player === "ffplay") return [player, "-autoexit", "-nodisp", file]
  if (player === "mpv") return [player, "--no-video", "--audio-display=no", file]
  if (player === "mplayer") return [player, "-vo", "null", file]
  if (player === "cvlc") return [player, "--play-and-exit", file]
  if (player === "powershell.exe")
    return [player, "-c", `(New-Object Media.SoundPlayer '${file.replace(/'/g, "''")}').PlaySync()`]
  return [player, file]
}

let cachedPlayer: Player | null | undefined
const cachedPaths = new Map<number, Promise<string>>()

export function pathDirs(rawPath: string, delim: string = delimiter): string[] {
  return rawPath.split(delim).filter(Boolean)
}

function pickPlayer(): Player | null {
  if (cachedPlayer !== undefined) return cachedPlayer
  const segments = pathDirs(process.env.PATH ?? "")
  cachedPlayer = PLAYERS.find((p) => segments.some((dir) => existsSync(join(dir, p)))) ?? null
  return cachedPlayer
}

function assetNameFor(assetPath: string, volume: number): string {
  const name = basename(assetPath)
  const ext = extname(name)
  return `${name.slice(0, name.length - ext.length)}@${Math.round(volume * 100)}${ext}`
}

async function ensureAsset(volume: number): Promise<string> {
  const cached = cachedPaths.get(volume)
  if (cached) return cached
  const pending = (async () => {
    mkdirSync(DIR, { recursive: true })
    const dest = join(DIR, assetNameFor(pulseAsset, volume))
    const out = Bun.file(dest)
    if (await out.exists()) return dest
    const source = Buffer.from(await Bun.file(pulseAsset).arrayBuffer())
    await Bun.write(out, scaleWavVolume(source, volume) ?? source)
    return dest
  })()
  cachedPaths.set(volume, pending)
  return pending
}

export function pulse(volume: number = persistedSoundVolume()): void {
  if (!(volume > 0)) return
  const player = pickPlayer()
  if (!player) return
  void ensureAsset(volume)
    .then((path) => {
      try {
        const proc = Bun.spawn(args(player, path), {
          stdin: "ignore",
          stdout: "ignore",
          stderr: "ignore",
        })
        proc.unref?.()
      } catch {}
    })
    .catch(() => undefined)
}
