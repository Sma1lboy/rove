import { expect, test } from "bun:test"
import { cleanSettings, fileStem, snapshotNotes } from "../src/shell/snapshot-notes"

test("settings from disk fall back field by field and start off", () => {
  expect(cleanSettings(undefined)).toEqual({ enabled: false, modifier: "shift", includeText: true, sound: true })
  expect(cleanSettings({ enabled: true, modifier: "hyper", sound: "yes" })).toEqual({
    enabled: true,
    modifier: "shift",
    includeText: true,
    sound: true,
  })
})

test("the notes file names the window and fences its text; no text means no file", () => {
  const at = new Date("2026-12-06T00:00:00Z")
  const base = { windowId: 1, app: "Xcode", bundleId: "com.apple.dt.Xcode", title: "Build failed" }
  expect(snapshotNotes(base, at)).toBeUndefined()
  const notes = snapshotNotes({ ...base, text: "Button: Run\n", textTruncated: true }, at) ?? ""
  expect(notes.startsWith("# Xcode — Build failed\n")).toBe(true)
  expect(notes).toContain("truncated")
  expect(notes).toContain("```\nButton: Run\n```")
  expect(fileStem({ app: "Google Chrome", bundleId: "com.google.Chrome" })).toBe("google-chrome")
  expect(fileStem({ app: "微信", bundleId: "com.tencent.xinWeChat" })).toBe("xinwechat")
})
