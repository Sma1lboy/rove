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
