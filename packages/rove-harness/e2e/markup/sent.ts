import { readFile, readdir } from "node:fs/promises"
import { join } from "node:path"
import type { Page } from "@playwright/test"

export const refuseCapture = () => {
  if (window !== window.top) return
  Reflect.set(window, "__roveAsked", 0)
  if (!navigator.mediaDevices) return
  navigator.mediaDevices.getDisplayMedia = async () => {
    Reflect.set(window, "__roveAsked", Number(Reflect.get(window, "__roveAsked")) + 1)
    throw new DOMException("refused", "NotAllowedError")
  }
}

export const countAsks = () => {
  const devices = navigator.mediaDevices
  if (window !== window.top || !devices) return
  const real = devices.getDisplayMedia.bind(devices)
  Reflect.set(window, "__roveAsked", 0)
  devices.getDisplayMedia = (asked) => {
    Reflect.set(window, "__roveAsked", Number(Reflect.get(window, "__roveAsked")) + 1)
    return real(asked)
  }
}

export const askedIn = (page: Page): Promise<number> => page.evaluate(() => Number(Reflect.get(window, "__roveAsked") ?? 0))

export async function sentTo(home: string): Promise<Map<string, string>> {
  const dir = join(home, ".rove", "attachments")
  const names = (await readdir(dir).catch(() => [] as string[])).filter((name) => name.endsWith(".png"))
  return new Map(names.map((name) => [name, join(dir, name)]))
}

export async function freshFrom(home: string, before: ReadonlyMap<string, string>): Promise<Buffer[]> {
  const nth = (name: string) => Number(/-(\d{1,2})\.png$/.exec(name)?.[1] ?? 1)
  const since = async () => [...(await sentTo(home))].filter(([name]) => !before.has(name))
  let fresh = await since()
  for (let i = 0; i < 20; i++) {
    await new Promise((done) => setTimeout(done, 700))
    const now = await since()
    const still = now.length > 0 && now.length === fresh.length
    fresh = now
    if (still) break
  }
  fresh.sort(([a], [b]) => nth(a) - nth(b))
  return Promise.all(fresh.map(([, path]) => readFile(path)))
}
