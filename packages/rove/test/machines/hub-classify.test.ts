import { classifyHandshakeFailure } from "@sma1lboy/rove-client/machines/hub.ts"
import { describe, expect, it } from "vitest"

describe("classifyHandshakeFailure", () => {
  it("calls a protocol-range rejection a mismatch, from either side of the wire", () => {
    expect(
      classifyHandshakeFailure(
        "Rove daemon is protocol v2 (min v2); this client is v5 (min v5). Restart the daemon (`rove daemon restart`) or upgrade Rove.",
      ),
    ).toBe("mismatch")
    expect(classifyHandshakeFailure("daemon is protocol v9 (min v9); this client is v5 (min v2). Upgrade Rove.")).toBe(
      "mismatch",
    )
  })

  it("calls everything else offline", () => {
    expect(classifyHandshakeFailure("connect ENOENT /x/daemon.sock")).toBe("offline")
    expect(classifyHandshakeFailure("socket closed before hello")).toBe("offline")
    expect(classifyHandshakeFailure("protocol error: bad frame")).toBe("offline")
  })
})
