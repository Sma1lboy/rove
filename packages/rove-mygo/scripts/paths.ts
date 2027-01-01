import { resolve } from "node:path"

export const PACKAGE = resolve(import.meta.dir, "..")
export const REPO = resolve(PACKAGE, "../..")
export const WEB = resolve(REPO, "packages/rove-web")
export const BUILD = resolve(PACKAGE, ".build")
export const MYGO = resolve(REPO, "vendor/mygo")
export const FONTS = resolve(REPO, "packages/rove-android/app/src/main/res/font")
export const ICON = resolve(REPO, "packages/rove-desktop/build/icon.png")
