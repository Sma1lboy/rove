import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  HOSTED_THEME_PACKAGES,
  ThemeInstallError,
  installThemePackageBundle,
  parseThemePackageBundle,
} from "@sma1lboy/rove-core/theme/install.ts"
import { scanUserThemes, userThemesDir } from "@sma1lboy/rove-core/theme/loader.ts"

const REPO = join(import.meta.dir, "../../..")
const before = process.env.ROVE_HOME_DIR
let home = ""
let built = ""

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-bundle-"))
  process.env.ROVE_HOME_DIR = home
  // What rove.run serves, built the way the deploy builds it.
  built = join(home, "site")
  execFileSync("node", [join(REPO, "packages/rove-landing/scripts/build-theme-packages.mjs"), "--out", built])
})
afterEach(() => {
  if (before === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = before
  rmSync(home, { recursive: true, force: true })
})

const served = (name: string) => parseThemePackageBundle(readFileSync(join(built, `${name}.package.json`), "utf8"))

describe("theme packages hosted on rove.run", () => {
  test("the catalogue names every package in docs/examples/themes, and each installs from its bundle", () => {
    expect(readdirSync(join(REPO, "docs/examples/themes")).sort()).toEqual([...HOSTED_THEME_PACKAGES])
    for (const name of HOSTED_THEME_PACKAGES) installThemePackageBundle(served(name), name, false)
    const scanned = scanUserThemes()
    expect(scanned.errors).toEqual([])
    expect(scanned.themes.filter((theme) => theme.package).map((theme) => theme.name)).toEqual([
      ...HOSTED_THEME_PACKAGES,
    ])
  })

  test("an installed package is kept unless the install is forced", () => {
    installThemePackageBundle(served("zen"), "zen", false)
    const marker = join(userThemesDir(), "zen", "mine.txt")
    writeFileSync(marker, "edited by hand")
    expect(() => installThemePackageBundle(served("zen"), "zen", false)).toThrow(ThemeInstallError)
    expect(existsSync(marker)).toBe(true)
    installThemePackageBundle(served("zen"), "zen", true)
    expect(existsSync(marker)).toBe(false)
  })

  test("a plain theme of the same name is not shadowed unless the install is forced", () => {
    mkdirSync(userThemesDir(), { recursive: true })
    writeFileSync(join(userThemesDir(), "zen.json"), "{}")
    expect(() => installThemePackageBundle(served("zen"), "zen", false)).toThrow(/zen\.json already exists/)
    expect(existsSync(join(userThemesDir(), "zen"))).toBe(false)
  })

  test("a bundle whose manifest names a component it does not carry writes nothing", () => {
    const { files: _dropped, ...rest } = served("zen")
    expect(() => installThemePackageBundle({ ...rest, files: {} }, "zen", false)).toThrow(/does not exist/)
    expect(existsSync(join(userThemesDir(), "zen"))).toBe(false)
  })
})
