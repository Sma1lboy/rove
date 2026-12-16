import { normalizePairCode, pairRoom } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import type { Computer } from "../machines/computers.ts"

const CLAIM_POLL_MS = 2000

type Claim =
  | { state: "pending"; verify: string; name: string }
  | { state: "approved"; server: string; code: string; token: string; name: string }
  | { state: "denied" }

export interface ClaimView {
  say(text: string, tone: "loading" | "error"): void
  verify(digits: string | null): void
  readonly signal?: AbortSignal
}

export async function claimPairCode(relay: string, typed: string, view: ClaimView): Promise<Computer | null> {
  const code = normalizePairCode(typed)
  if (!code) {
    view.say(t("pairing.codeInvalid"), "error")
    return null
  }
  view.say(t("pairing.codeFinding"), "loading")
  const { RelayTunnelClient } = await import("@hsinsekai-nanami/client")
  const tunnel = new RelayTunnelClient({ serverUrl: relay, code: pairRoom(code), quiet: true })
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("")
  try {
    await tunnel.connect()
    while (!view.signal?.aborted) {
      const res = await tunnel.fetch("/pair/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, userAgent: navigator.userAgent }),
      })
      const reply = res.json() as Claim
      if (reply.state === "approved") {
        return { server: reply.server, code: reply.code, token: reply.token, name: reply.name }
      }
      if (reply.state !== "pending") {
        view.say(t("pairing.codeDenied"), "error")
        return null
      }
      view.verify(reply.verify)
      view.say(t("pairing.codeWaiting", { computer: reply.name }), "loading")
      await new Promise((done) => setTimeout(done, CLAIM_POLL_MS))
    }
    return null
  } catch {
    view.say(t("pairing.codeNoAnswer"), "error")
    return null
  } finally {
    view.verify(null)
    tunnel.close()
  }
}
