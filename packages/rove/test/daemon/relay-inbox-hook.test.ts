import { createHmac, randomUUID } from "node:crypto"
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { defaultInboxMessagesPath, defaultInboxPath } from "@sma1lboy/rove-daemon/daemon/stores/inbox/relay-inbox.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { automation } from "./automation-runner-fixtures.ts"
import { type Made, box } from "./relay-inbox-box.ts"

type Hooked = { id: string; webhookUrl: string; webhookSecret?: string; token?: string; webhook: { since: string } }
type Answer = { status: number; reason: string }
type Box = Awaited<ReturnType<typeof box>>

const keyOf = (url: string) => url.split("/h/")[1] as string
const sign = (secret: string, body: Buffer) => `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`
const json = { contentType: "application/json" }

const post = (b: Box, key: string, body: string | Buffer, headers: Record<string, string> = json) =>
  b.call<Answer>("inbox.hook", { key, body: Buffer.from(body).toString("base64"), headers })

function github(b: Box, made: Hooked, payload: unknown, over: Record<string, string> = {}) {
  const body = Buffer.from(JSON.stringify(payload))
  return post(b, keyOf(made.webhookUrl), body, {
    contentType: "application/json",
    event: "push",
    delivery: randomUUID(),
    signature: sign(made.webhookSecret as string, body),
    ...over,
  })
}

const stored = () =>
  JSON.parse(readFileSync(defaultInboxMessagesPath(), "utf8")) as {
    from: string
    text: string
    channel: { id: string }
  }[]
const recent = async (b: Box, id: string) => (await b.status()).tokens.find((t) => t.id === id)?.recent ?? []

describe("webhook channels", () => {
  const home = process.env.ROVE_HOME_DIR
  beforeEach(() => {
    process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-inbox-hook-"))
  })
  afterEach(() => {
    vi.useRealTimers()
    process.env.ROVE_HOME_DIR = home
  })

  it("a JSON webhook channel needs no token; the private link delivers JSON and refuses anything else", async () => {
    const b = await box()
    const old = await b.call<Made>("inbox.tokenAdd", { name: "build_watch_night" })
    const made = await b.call<Hooked>("inbox.tokenAdd", { name: "deploy_events_demo", webhook: "json" })
    expect(made.token).toBeUndefined()
    expect(made.webhookSecret).toBeUndefined()
    expect(made.webhookUrl).toMatch(/\/in\/[A-Za-z0-9_-]+\/h\/[A-Za-z0-9_-]{43}$/)
    const rows = (await b.status()).tokens as unknown as { id: string; webhook: unknown; pending: boolean }[]
    expect(rows.map((r) => [r.id, r.webhook === null, r.pending])).toEqual([
      [old.id, true, false],
      [made.id, false, false],
    ])
    const key = keyOf(made.webhookUrl)
    expect(await post(b, key, JSON.stringify({ kind: "agent", build: 41, ok: true }))).toEqual({
      status: 202,
      reason: "accepted",
    })
    expect(stored().map((m) => [m.from, m.channel.id, m.text.includes('"build": 41')])).toEqual([
      ["deploy_events_demo", made.id, true],
    ])
    expect(b.prompts).toEqual([])
    expect(await post(b, key, "build=41", { contentType: "application/x-www-form-urlencoded" })).toMatchObject({
      status: 415,
    })
    expect(await post(b, key, "{not json")).toMatchObject({ status: 400, reason: "bad_json" })
    expect(await post(b, key, Buffer.from([0x7b, 0xff, 0x7d]))).toMatchObject({ status: 400 })
    expect(await post(b, key, "{}", { contentType: "x".repeat(300) })).toMatchObject({ status: 400 })
    expect(await post(b, key, "x".repeat(1024 * 1024 + 1))).toMatchObject({ status: 413 })
    expect(await post(b, "A".repeat(43), "{}")).toEqual({ status: 404, reason: "not_found" })
    expect(await post(b, "short", "{}")).toEqual({ status: 404, reason: "not_found" })
  })

  it("GitHub mode checks the signature over the raw body, answers ping without running, and keeps each delivery once", async () => {
    const b = await box()
    const made = await b.call<Hooked>("inbox.tokenAdd", { name: "repo_events_demo", webhook: "github" })
    expect(made.webhookSecret).toMatch(/^[0-9a-f]{64}$/)
    expect(made.webhookUrl).not.toContain(made.webhookSecret)
    const body = Buffer.from('{"ref":"refs/heads/main","repository":{"full_name":"demo/app"},"note":"构建"}')
    const signed = {
      contentType: "application/json",
      event: "push",
      delivery: "d-1",
      signature: sign(made.webhookSecret as string, body),
    }
    const key = keyOf(made.webhookUrl)
    for (const signature of [
      undefined,
      "",
      signed.signature.slice(0, -1),
      `${signed.signature}0`,
      signed.signature.replace("sha256=", "SHA256="),
      `sha1=${"0".repeat(40)}`,
    ])
      expect(
        await post(b, key, body, { ...signed, ...(signature === undefined ? { signature: "" } : { signature }) }),
      ).toMatchObject({ status: 401 })
    expect(await post(b, key, Buffer.concat([body, Buffer.from(" ")]), signed)).toMatchObject({ status: 401 })
    expect(await post(b, key, body, { ...signed, delivery: "" })).toMatchObject({ status: 400 })
    expect(await github(b, made, { zen: "ping" }, { event: "ping" })).toEqual({ status: 200, reason: "pong" })
    expect(existsMessages()).toBe(false)
    expect(await post(b, key, body, signed)).toEqual({ status: 202, reason: "accepted" })
    expect(await post(b, key, body, signed)).toEqual({ status: 200, reason: "duplicate" })
    expect(stored()).toHaveLength(1)
    expect(stored()[0]?.text).toMatch(/^push demo\/app/)
    const after = await recent(b, made.id)
    expect(after.filter((r) => r.accepted)).toHaveLength(1)
    expect(after.filter((r) => !r.accepted).map((r) => r.reason)).toContain("bad_signature")
  })

  it("a failed handoff is answered 5xx and the same delivery is taken again on retry; concurrent copies wait", async () => {
    const b = await box()
    const made = await b.call<Hooked>("inbox.tokenAdd", { name: "repo_events_demo", webhook: "github", bot: "scout" })
    const body = Buffer.from('{"action":"opened","issue":{"number":7}}')
    const headers = {
      contentType: "application/json",
      event: "issues",
      delivery: "d-7",
      signature: sign(made.webhookSecret as string, body),
    }
    const key = keyOf(made.webhookUrl)
    b.failWith(new Error("socket gone"))
    expect(await post(b, key, body, headers)).toEqual({ status: 503, reason: "bot_unreachable" })
    b.failWith(null)
    const release = b.hold()
    const first = post(b, key, body, headers)
    await vi.waitFor(async () => expect((await recent(b, made.id))[0]?.reason).toBe("handing_off"))
    expect(await post(b, key, body, headers)).toEqual({ status: 409, reason: "in_progress" })
    release()
    expect(await first).toEqual({ status: 202, reason: "accepted" })
    expect(await post(b, key, body, headers)).toEqual({ status: 200, reason: "duplicate" })
    expect(b.sent).toHaveLength(1)
    expect((b.sent[0]?.source as unknown as { sender: string }).sender).toBe("repo_events_demo")
    expect(b.sent[0]?.prompt).not.toContain(keyOf(made.webhookUrl))
    expect(b.sent[0]?.prompt).not.toContain(made.webhookSecret)
  })

  it("past the 8s budget it answers 503 without claiming success; once the handoff lands a retry is a duplicate", async () => {
    const b = await box()
    const made = await b.call<Hooked>("inbox.tokenAdd", { name: "repo_events_demo", webhook: "github", bot: "scout" })
    const body = Buffer.from('{"action":"closed"}')
    const headers = {
      contentType: "application/json",
      event: "issues",
      delivery: "d-9",
      signature: sign(made.webhookSecret as string, body),
    }
    const release = b.hold()
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    const slow = post(b, keyOf(made.webhookUrl), body, headers)
    await vi.waitFor(async () => expect(b.waiting()).toBe(true), { interval: 5 })
    await vi.advanceTimersByTimeAsync(8_001)
    expect(await slow).toEqual({ status: 503, reason: "still_handing_off" })
    expect((await recent(b, made.id))[0]?.reason).toBe("handing_off")
    expect(await post(b, keyOf(made.webhookUrl), body, headers)).toEqual({ status: 409, reason: "in_progress" })
    vi.useRealTimers()
    release()
    await vi.waitFor(async () => expect((await recent(b, made.id))[0]?.reason).toBe("sent_to_bot"))
    expect(await post(b, keyOf(made.webhookUrl), body, headers)).toEqual({ status: 200, reason: "duplicate" })
  })

  it("a handoff that lands after a rotate or a revoke never writes its delivery into the new generation", async () => {
    const b = await box()
    const made = await b.call<Hooked>("inbox.tokenAdd", {
      id: "gen",
      name: "repo_events_demo",
      webhook: "github",
      bot: "scout",
    })
    const body = Buffer.from('{"action":"opened"}')
    const headers = {
      contentType: "application/json",
      event: "issues",
      delivery: "d-gen",
      signature: sign(made.webhookSecret as string, body),
    }
    const release = b.hold()
    const late = post(b, keyOf(made.webhookUrl), body, headers)
    await vi.waitFor(() => expect(b.waiting()).toBe(true))
    const rotated = await b.call<Hooked>("inbox.tokenWebhook", { id: "gen", op: "rotate" })
    release()
    expect(await late).toEqual({ status: 202, reason: "accepted" })
    const resigned = { ...headers, signature: sign(rotated.webhookSecret as string, body) }
    expect(await post(b, keyOf(rotated.webhookUrl), body, resigned)).toEqual({ status: 202, reason: "accepted" })
    const again = b.hold()
    const lost = post(b, keyOf(rotated.webhookUrl), body, { ...resigned, delivery: "d-gen-2" })
    await vi.waitFor(() => expect(b.waiting()).toBe(true))
    await b.call("inbox.tokenRevoke", { id: "gen" })
    const remade = await b.call<Hooked>("inbox.tokenAdd", {
      id: "gen",
      name: "repo_events_demo",
      webhook: "github",
      bot: "scout",
    })
    again()
    await lost
    expect((await recent(b, "gen")).map((r) => r.reason)).toEqual([])
    const fresh = { ...headers, delivery: "d-gen-2", signature: sign(remade.webhookSecret as string, body) }
    expect(await post(b, keyOf(remade.webhookUrl), body, fresh)).toEqual({ status: 202, reason: "accepted" })
  })

  it("a GitHub channel without a usable secret or with an unknown mode is refused, and bad JSON never sticks in progress", async () => {
    const b = await box()
    const made = await b.call<Hooked>("inbox.tokenAdd", { name: "repo_events_demo", webhook: "github" })
    const deep = Buffer.from(`${"[".repeat(200_000)}${"]".repeat(200_000)}`)
    const headers = {
      contentType: "application/json",
      event: "push",
      delivery: "d-deep",
      signature: sign(made.webhookSecret as string, deep),
    }
    expect(await post(b, keyOf(made.webhookUrl), deep, headers)).toMatchObject({ status: 400, reason: "bad_json" })
    const ok = Buffer.from('{"ref":"refs/heads/main"}')
    expect(
      await post(b, keyOf(made.webhookUrl), ok, { ...headers, signature: sign(made.webhookSecret as string, ok) }),
    ).toEqual({
      status: 202,
      reason: "accepted",
    })
    const file = JSON.parse(readFileSync(defaultInboxPath(), "utf8"))
    const key = keyOf(made.webhookUrl)
    for (const hook of [
      { mode: "github" },
      { mode: "github", secret: "" },
      { mode: "github", secret: "short" },
      { mode: "plain" },
    ]) {
      process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-inbox-hook-"))
      mkdirSync(dirname(defaultInboxPath()), { recursive: true })
      const tokens = file.tokens.map((t: { hook: object }) => ({
        ...t,
        hook: { ...t.hook, ...hook, ...("secret" in hook ? {} : { secret: undefined }) },
      }))
      writeFileSync(defaultInboxPath(), JSON.stringify({ ...file, tokens }))
      const fresh = await box()
      expect(await post(fresh, key, ok, { ...headers, delivery: "d-x", signature: sign("", ok) })).toEqual({
        status: 404,
        reason: "not_found",
      })
      expect(await post(fresh, key, "{}", json)).toEqual({ status: 404, reason: "not_found" })
    }
  })

  it("rotate, off, a stale window, revoke and recreate, pending and expired channels never open the old link", async () => {
    const b = await box()
    const made = await b.call<Hooked>("inbox.tokenAdd", { id: "hooky", name: "deploy_events_demo", webhook: "json" })
    const [row] = (await b.status()).tokens
    const seen = { createdAt: row!.createdAt, since: made.webhook.since }
    const rotated = await b.call<Hooked>("inbox.tokenWebhook", { id: made.id, op: "rotate", expect: seen })
    expect(await post(b, keyOf(made.webhookUrl), "{}")).toMatchObject({ status: 404 })
    expect(await post(b, keyOf(rotated.webhookUrl), "{}")).toMatchObject({ status: 202 })
    await expect(b.call("inbox.tokenWebhook", { id: made.id, op: "off", expect: seen })).rejects.toMatchObject({
      name: "STALE",
    })
    expect(await post(b, keyOf(rotated.webhookUrl), "{}")).toMatchObject({ status: 202 })
    await b.call("inbox.tokenWebhook", { id: made.id, op: "off" })
    expect(await post(b, keyOf(rotated.webhookUrl), "{}")).toMatchObject({ status: 404 })
    const again = await b.call<Hooked>("inbox.tokenWebhook", { id: made.id, op: "on", mode: "json" })
    await b.call("inbox.tokenRevoke", { id: "hooky" })
    await b.call("inbox.tokenAdd", { id: "hooky", name: "deploy_events_demo", webhook: "json" })
    expect(await post(b, keyOf(again.webhookUrl), "{}")).toMatchObject({ status: 404 })
    const pending = await b.call<Made>("inbox.tokenAdd", { name: "claim_me_demo", bot: "scout", pending: true })
    await expect(b.call("inbox.tokenWebhook", { id: pending.id, op: "on" })).rejects.toMatchObject({ name: "PENDING" })
    const short = await b.call<Hooked>("inbox.tokenAdd", { name: "short_lived_demo", webhook: "json", expires: "1h" })
    const shortGit = await b.call<Hooked>("inbox.tokenAdd", {
      name: "short_git_demo",
      webhook: "github",
      expires: "1h",
    })
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 2 * 3_600_000 })
    expect(await post(b, keyOf(short.webhookUrl), "{}")).toMatchObject({ status: 404 })
    expect(await github(b, shortGit, { zen: "ping" }, { event: "ping" })).toEqual({ status: 404, reason: "not_found" })
    await expect(b.call("inbox.tokenWebhook", { id: short.id, op: "rotate" })).rejects.toMatchObject({
      name: "EXPIRED",
    })
  })

  it("a webhook to a routine channel answers only once the run is queued; an off routine is refused", async () => {
    const b = await box()
    const routine = await b.routines.create(automation({ name: "nightly_digest_demo" }))
    const made = await b.call<Hooked>("inbox.tokenAdd", {
      name: "ci_to_routine_demo",
      webhook: "json",
      to: `routine:${routine.id}`,
    })
    expect(await post(b, keyOf(made.webhookUrl), '{"build":41}')).toEqual({ status: 202, reason: "accepted" })
    expect(b.prompts.join("\n")).toContain('"build": 41')
    await b.routines.update(routine.id, { enabled: false })
    expect(await post(b, keyOf(made.webhookUrl), '{"build":42}')).toEqual({
      status: 409,
      reason: "routine_unavailable",
    })
  })

  it("the encrypted token keeps working beside the webhook, and a webhook channel can still be given a token", async () => {
    const b = await box()
    const made = await b.call<Hooked>("inbox.tokenAdd", { name: "deploy_events_demo", webhook: "json" })
    const issued = await b.call<Made>("inbox.tokenIssue", { id: made.id })
    expect((await b.send(issued.token, issued.recipient, "Deploy 12 done.")).status).toBe(202)
    expect(await post(b, keyOf(made.webhookUrl), '{"deploy":13}')).toMatchObject({ status: 202 })
    expect(stored().map((m) => m.from)).toEqual(["deploy_events_demo", "deploy_events_demo"])
  })
})

function existsMessages(): boolean {
  try {
    return stored().length > 0
  } catch {
    return false
  }
}
