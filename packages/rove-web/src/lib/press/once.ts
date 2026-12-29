import { dismissToastsAbout, toast } from "../../ui.ts"

const running = new Set<string>()

export async function once<T>(key: string, label: string, run: () => Promise<T>): Promise<T | undefined> {
  if (running.has(key)) return
  running.add(key)
  toast(label, "info", undefined, 600_000, key)
  try {
    return await run()
  } finally {
    running.delete(key)
    dismissToastsAbout(key)
  }
}
