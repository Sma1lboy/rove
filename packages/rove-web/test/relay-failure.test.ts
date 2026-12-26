import { expect, test } from "bun:test"
import { ensureLocale, locale } from "../src/i18n/index.ts"
import { relayFailure } from "../src/relay/open/relay-failure.ts"

test("a guest whose link reaches no computer is sent to the owner, and the owner to the command", async () => {
  await ensureLocale("en")
  locale.set("en")
  const gone = new Error("closed 4404 No agent connected")
  for (const token of ["guest-1", "part-1", "space-1"]) {
    expect(relayFailure(gone, token)).toContain("Ask them for a new link")
    expect(relayFailure(gone, token)).not.toContain("rove --web")
  }
  for (const token of ["owner", undefined]) expect(relayFailure(gone, token)).toContain("rove --web")
  expect(relayFailure(new Error("broken"), "space-1")).toContain("broken")
})
