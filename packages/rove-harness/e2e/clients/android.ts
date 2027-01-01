import { execFileSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { type AndroidDevice, type Page, _android } from "@playwright/test"
import { SHOTS, TGZ, at, check, install, main, seed, sleep, until, version, web } from "./lib.ts"
import { firstSession, route } from "./route.ts"

const PORT = 7661
const PKG = "run.rove.mobile"
const adb = (...args: string[]) => execFileSync("adb", args, { encoding: "utf8", maxBuffer: 1 << 26, timeout: 120_000 })
const sh = (line: string) => adb("shell", line)
const dump = () => {
  sh("uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; true")
  return sh("cat /sdcard/ui.xml")
}
const spot = (xml: string, what: RegExp) => {
  for (const [node] of xml.matchAll(/<node [^>]*>/g)) {
    const said = `${/ text="([^"]*)"/.exec(node)?.[1] ?? ""}|${/content-desc="([^"]*)"/.exec(node)?.[1] ?? ""}`
    const b = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node)
    if (b && said.split("|").some((one) => what.test(one.trim()))) return [(Number(b[1]) + Number(b[3])) >> 1, (Number(b[2]) + Number(b[4])) >> 1] as const
  }
  return null
}
const open = (link: string) => sh(`am start -W -a android.intent.action.VIEW -d 'rove://pair?url=${encodeURIComponent(link)}' ${PKG}`)
const grant = () => {
  for (const one of ["POST_NOTIFICATIONS", "RECORD_AUDIO", "CAMERA"]) try { sh(`pm grant ${PKG} android.permission.${one}`) } catch {}
}
await main(async () => {
  at("set up")
  install(TGZ())
  console.log("version", version())
  seed()
  firstSession()
  const w = await web(PORT)
  adb("reverse", `tcp:${PORT}`, `tcp:${PORT}`)
  console.log("android", sh("getprop ro.build.version.release").trim(), "webview", /versionName=(\S+)/.exec(sh("dumpsys package com.google.android.webview"))?.[1])

  at("app built from the frozen source")
  adb("install", "-r", process.env.CLIENTS_APK as string)
  grant()
  const [device] = (await _android.devices()) as [AndroidDevice]
  const pageOf = async (): Promise<Page> => {
    const view = await device.webView({ pkg: PKG }, { timeout: 60_000 })
    return view.page()
  }
  open(w.url)
  await route(await pageOf(), {
    name: "android",
    phone: true,
    mouse: true,
    reopen: async () => {
      sh(`am force-stop ${PKG}`)
      await sleep(2000)
      sh(`monkey -p ${PKG} -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1`)
      return pageOf()
    },
  }).catch((e: Error) => check("the route runs to its end", false, e.message.slice(0, 600)))
  try { writeFileSync(join(SHOTS, "logcat.txt"), adb("logcat", "-d", "-t", "4000")) } catch (e) { console.log("logcat", String(e).slice(0, 200), execFileSync("adb", ["devices"], { encoding: "utf8" })) }
  writeFileSync(join(SHOTS, "android-screen.png"), execFileSync("adb", ["exec-out", "screencap", "-p"], { maxBuffer: 1 << 26 }))

  at("the app people can download now")
  adb("uninstall", PKG)
  adb("install", process.env.CLIENTS_APK_OUT as string)
  grant()
  console.log("version", /versionName=\S+/.exec(sh(`dumpsys package ${PKG}`))?.[0], /versionCode=\d+/.exec(sh(`dumpsys package ${PKG}`))?.[0])
  open(w.url)
  let xml = ""
  const sees = (what: RegExp, ms = 45_000) => until(() => spot((xml = dump()), what), ms)
  const tap = async (what: RegExp, ms?: number) => {
    const there = await sees(what, ms)
    const p = spot(xml, what)
    if (p) sh(`input tap ${p[0]} ${p[1]}`)
    await sleep(1500)
    return there
  }
  const words = () => [...xml.matchAll(/ text="([^"]+)"/g)].map((m) => m[1]).join(" | ").slice(0, 700)
  check("the session list shows", await sees(/already-here/i), words())
  writeFileSync(join(SHOTS, "android-old-1.xml"), xml)
  await tap(/^New session/)
  await sees(/Choose folder|acme-api/)
  if (spot(xml, /^Choose folder/)) {
    await tap(/^Choose folder/)
    await tap(/^acme-api/)
  }
  const box = /class="android.widget.EditText"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec((xml = dump()))
  if (box) sh(`input tap ${(Number(box[1]) + Number(box[3])) >> 1} ${(Number(box[2]) + Number(box[4])) >> 1}`)
  await sleep(1000)
  sh("input text old-app-word")
  await sleep(1000)
  check("a session starts from it", await tap(/^Start session/), words())
  check("the agent's reply shows", await sees(/Stand-in heard: old-app-word/), words())
  writeFileSync(join(SHOTS, "android-old-2.xml"), xml)
  sh(`am force-stop ${PKG}`)
  await sleep(1500)
  sh(`monkey -p ${PKG} -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1`)
  check("opened again, the session is there", await sees(/old-app-word/), words())
  writeFileSync(join(SHOTS, "android-old-3.xml"), xml)
  w.proc.kill()
})
