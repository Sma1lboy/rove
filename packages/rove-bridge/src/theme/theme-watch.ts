import { statSync } from "node:fs"
import { join } from "node:path"
import { userThemesDir } from "@sma1lboy/rove-core/theme/loader.ts"
import { THEME_PACKAGE_FILE } from "@sma1lboy/rove-core/theme/package/types.ts"
import { themePick } from "@sma1lboy/rove-core/theme/theme-data.ts"
import { startFileWatchTrigger } from "@sma1lboy/rove-daemon/daemon/automations/file-watch-trigger.ts"

const mtime = (path: string): number => statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? 0

export function themeStamp(state: Readonly<Record<string, unknown>>, dir: string = userThemesDir()): string {
  const picks = (["light", "dark"] as const).map((mode) => {
    const name = themePick(state, mode)
    const pack = join(dir, name)
    return [name, mtime(`${pack}.json`), mtime(pack), mtime(join(pack, THEME_PACKAGE_FILE))].join(":")
  })
  return [...picks, state.themeMode].join("|")
}

export function watchThemePick(
  statePath: string,
  readState: () => Record<string, unknown>,
  onChange: () => void,
  debounceMs = 150,
): () => void {
  let last = themeStamp(readState())
  return startFileWatchTrigger({
    filePath: statePath,
    debounceMs,
    onTrigger: () => {
      const next = themeStamp(readState())
      if (next === last) return
      last = next
      onChange()
    },
    onError: () => {},
  })
}
