import { expect, test } from "bun:test"
import { assetName, newerAsset } from "../src/shell/self-update"

const asset = (updated_at: string) => ({
  name: "Rove-mac-arm64.dmg",
  updated_at,
  browser_download_url: "https://x/y.dmg",
})

test("an installer uploaded well after this build is an update; this build's own upload is not", () => {
  const built = "2026-12-04T02:00:00Z"
  const name = assetName("darwin", "arm64")!
  expect(newerAsset([asset("2026-12-04T02:20:00Z")], name, built)).toBeNull()
  expect(newerAsset([asset("2026-12-05T09:00:00Z")], name, built)?.browser_download_url).toBe("https://x/y.dmg")
  expect(newerAsset([asset("2026-12-05T09:00:00Z")], assetName("win32", "x64")!, built)).toBeNull()
})
