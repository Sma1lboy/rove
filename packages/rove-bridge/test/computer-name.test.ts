import { expect, test } from "bun:test"
import { plainHost } from "../src/computer-name.ts"

test("a network hostname drops its local-network suffix", () => {
  expect(plainHost("Mac.lan")).toBe("Mac")
  expect(plainHost("studio.local")).toBe("studio")
  expect(plainHost("box.example.com")).toBe("box.example.com")
})
