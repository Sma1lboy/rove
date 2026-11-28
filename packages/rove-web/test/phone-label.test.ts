import { expect, test } from "bun:test"
import { phoneLabel } from "../src/settings-phone-connector.tsx"

test("a paired phone is named from the user agent its page reported, and only as far as it says", () => {
  // The iPhone app's WKWebView and Safari report the same platform part.
  expect(phoneLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15")).toBe(
    "iPhone · iOS 18.1",
  )
  expect(phoneLabel("Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15")).toBe("iPad · iPadOS 17.4")
  expect(phoneLabel("Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36")).toBe("Android 15")
  expect(phoneLabel("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)")).toBeNull()
  expect(phoneLabel(undefined)).toBeNull()
})

test("the Rove app's user agent names the model and the real iOS version, falling back to the raw model id", () => {
  const app = (model: string) =>
    `Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 RoveApp/2026112807 (${model}; 3fa9c1d2; 26.5)`
  expect(phoneLabel(app("iPhone17,3"))).toBe("iPhone 16 · iOS 26.5 · Rove app")
  expect(phoneLabel(app("iPhone99,1"))).toBe("iPhone99,1 · iOS 26.5 · Rove app")
})
