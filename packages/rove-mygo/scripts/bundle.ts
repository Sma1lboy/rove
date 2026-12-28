import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { resolve } from "node:path"
import { buildApp, sign } from "./build-app.ts"
import { buildWeb } from "./build-web.ts"
import { BUILD, FONTS, ICON, PACKAGE } from "./paths.ts"
import { TERMINAL_LIBRARY, setUp } from "./setup.ts"

const NAME = "Rove MyGo Preview"
export const APP = resolve(BUILD, `${NAME}.app`)
const CONTENTS = resolve(APP, "Contents")
const RESOURCES = resolve(CONTENTS, "Resources")

const plist = (version: string) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>${NAME}</string>
<key>CFBundleDisplayName</key><string>${NAME}</string>
<key>CFBundleIdentifier</key><string>run.rove.mygo.preview</string>
<key>CFBundleExecutable</key><string>rove-mygo</string>
<key>CFBundleIconFile</key><string>icon</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>0.0.1</string>
<key>CFBundleVersion</key><string>${version}</string>
<key>LSMinimumSystemVersion</key><string>14.0</string>
<key>NSHighResolutionCapable</key><true/>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsArbitraryLoadsInWebContent</key><true/><key>NSAllowsLocalNetworking</key><true/></dict>
<key>CFBundleAllowMixedLocalizations</key><true/>
<key>CFBundleLocalizations</key><array><string>zh-Hans</string><string>en</string></array>
</dict></plist>
`

async function makeIcon(out: string) {
  const work = mkdtempSync(resolve(tmpdir(), "rove-mygo-icon-"))
  const set = resolve(work, "icon.iconset")
  mkdirSync(set)
  for (const size of [16, 32, 128, 256, 512]) {
    for (const scale of [1, 2]) {
      const name = `icon_${size}x${size}${scale === 2 ? "@2x" : ""}.png`
      await Bun.$`sips -z ${size * scale} ${size * scale} ${ICON} --out ${resolve(set, name)}`.quiet()
    }
  }
  await Bun.$`iconutil -c icns ${set} -o ${out}`.quiet()
  rmSync(work, { recursive: true })
}

export async function makeBundle() {
  await setUp()
  await buildWeb()
  rmSync(APP, { recursive: true, force: true })
  for (const dir of ["MacOS", "Resources/js/assets", "Resources/fonts"])
    mkdirSync(resolve(CONTENTS, dir), { recursive: true })
  await buildApp(resolve(CONTENTS, "MacOS/rove-mygo"), { automation: false })
  for (const file of ["live.js", "demo.js", "worker-data.js", "worker-find.js", "worker-mermaid.js", "assets", "fonts"])
    cpSync(resolve(BUILD, "js", file), resolve(RESOURCES, "js", file), { recursive: true })
  for (const font of readdirSync(FONTS).filter((name) => /^jetbrains_mono_.*\.ttf$/.test(name)))
    cpSync(resolve(FONTS, font), resolve(RESOURCES, "fonts", font))
  cpSync(TERMINAL_LIBRARY, resolve(RESOURCES, "libghostty-vt.dylib"))
  await makeIcon(resolve(RESOURCES, "icon.icns"))
  const commit = (await Bun.$`git rev-parse --short HEAD`.cwd(PACKAGE).text()).trim()
  writeFileSync(resolve(CONTENTS, "Info.plist"), plist(commit))
  await Bun.$`codesign --force --sign - ${resolve(RESOURCES, "libghostty-vt.dylib")}`.quiet()
  await sign(APP)
  await Bun.$`codesign --verify --deep --strict ${APP}`.quiet()
  return APP
}

if (import.meta.main) console.log(await makeBundle())
