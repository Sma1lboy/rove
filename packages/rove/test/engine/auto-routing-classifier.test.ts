import http from "node:http"
import type { AddressInfo } from "node:net"
import {
  type ClassifierConfig,
  JEV_ENDPOINT,
  PROMPT_LIMIT,
  classifyTier,
  jevRequest,
  readClassifierConfig,
} from "@sma1lboy/rove-core/engine/routing/auto-routing-classifier.ts"
import { DEFAULT_TIER_RUBRIC } from "@sma1lboy/rove-core/engine/routing/tier-rubric.generated.ts"
import { describe, expect, it } from "vitest"

const from = (state: Record<string, unknown>) => (key: string) => state[key]

const config = (over: Partial<ClassifierConfig> = {}): ClassifierConfig => ({
  mode: { kind: "jev" },
  threshold: 0.5,
  timeoutMs: 1000,
  model: "jev-latest",
  keyEnv: "TYPESAFE_API_KEY",
  ...over,
})

const env = { TYPESAFE_API_KEY: "apikey_test" } as NodeJS.ProcessEnv

const secrets =
  (stored?: string) =>
  (name: string, e: NodeJS.ProcessEnv): string | undefined =>
    e[name]?.trim() || stored

function stubFetch(body: unknown, init: { status?: number; headers?: Record<string, string> } = {}) {
  const calls: { url: string; init: RequestInit }[] = []
  const fn = (async (url: string | URL | Request, reqInit: RequestInit = {}) => {
    calls.push({ url: String(url), init: reqInit })
    return {
      ok: (init.status ?? 200) < 400,
      status: init.status ?? 200,
      headers: new Headers(init.headers ?? {}),
      json: async () => body,
    } as Response
  }) as unknown as typeof globalThis.fetch
  return { fn, calls }
}

const choiceAnswer = (over: Record<string, unknown> = {}) => ({
  model: "jev-1.13.0",
  answers: {
    verdict: {
      type: "choice",
      choice: "deep",
      confidence: 0.71,
      probabilities: { swift: 0.05, standard: 0.2, deep: 0.75 },
      ...over,
    },
  },
})

const headersOf = (call: { init: RequestInit } | undefined) => (call?.init.headers ?? {}) as Record<string, string>

describe("readClassifierConfig", () => {
  it("is off when nothing is persisted — the setting has to be asked for", () => {
    expect(readClassifierConfig(from({})).mode).toEqual({ kind: "off" })
  })

  it("reads jev and an https endpoint", () => {
    expect(readClassifierConfig(from({ "autoRouting.classifier": "jev" })).mode).toEqual({ kind: "jev" })
    expect(readClassifierConfig(from({ "autoRouting.classifier": "https://tiers.internal/pick" })).mode).toEqual({
      kind: "url",
      url: "https://tiers.internal/pick",
    })
  })

  it.each(["Jev", "jevv", "on", "true", "tiers.internal/pick", "ftp://x/y", ""])(
    "reads unrecognizable %j as off — a typo must not become 'send it somewhere'",
    (raw) => {
      expect(readClassifierConfig(from({ "autoRouting.classifier": raw })).mode).toEqual({ kind: "off" })
    },
  )

  it.each(["http://127.0.0.1:8000/tier", "http://localhost:8000/tier", "http://[::1]:8000/tier"])(
    "takes http:// for loopback host %s",
    (url) => {
      expect(readClassifierConfig(from({ "autoRouting.classifier": url })).mode).toMatchObject({ kind: "url", url })
    },
  )

  it("refuses http:// for a non-loopback host", () => {
    const refused = readClassifierConfig(from({ "autoRouting.classifier": "http://tiers.internal/pick" })).mode
    expect(refused.kind).toBe("refused")
    expect(refused.kind === "refused" && refused.why).toMatch(/https:\/\/ for tiers\.internal/)
  })

  it("gives each mode its OWN key variable, so a mode switch cannot move a credential", () => {
    expect(readClassifierConfig(from({ "autoRouting.classifier": "jev" })).keyEnv).toBe("TYPESAFE_API_KEY")
    expect(
      readClassifierConfig(from({ "autoRouting.classifier": "jev", "autoRouting.classifierKeyEnv": "TS_PROD" })).keyEnv,
    ).toBe("TS_PROD")
    const custom = { "autoRouting.classifier": "https://t.internal/p", "autoRouting.classifierKeyEnv": "TS_PROD" }
    expect(readClassifierConfig(from(custom)).keyEnv).toBeUndefined()
    expect(readClassifierConfig(from({ ...custom, "autoRouting.classifierCustomKeyEnv": "MINE" })).keyEnv).toBe("MINE")
  })

  it("takes a threshold stored as a number or a numeric string", () => {
    expect(readClassifierConfig(from({ "autoRouting.classifierThreshold": 0.9 })).threshold).toBe(0.9)
    expect(readClassifierConfig(from({ "autoRouting.classifierThreshold": "0.8" })).threshold).toBe(0.8)
  })

  it("REFUSES an out-of-range threshold instead of clamping it", () => {
    expect(readClassifierConfig(from({ "autoRouting.classifierThreshold": 50 })).threshold).toBe(0.5)
    expect(readClassifierConfig(from({ "autoRouting.classifierThreshold": -2 })).threshold).toBe(0.5)
    expect(readClassifierConfig(from({ "autoRouting.classifierTimeoutMs": 10 })).timeoutMs).toBe(4000)
    expect(readClassifierConfig(from({ "autoRouting.classifierTimeoutMs": 900_000 })).timeoutMs).toBe(4000)
  })

  it.each(["", "   ", "soon"])("reads junk or BLANK threshold %j as unset, not as a floor of zero", (blank) => {
    expect(readClassifierConfig(from({ "autoRouting.classifierThreshold": blank })).threshold).toBe(0.5)
  })
})

describe("classifyTier — every failure is a decline", () => {
  it("sends nothing at all while the classifier is off", async () => {
    const { fn, calls } = stubFetch(choiceAnswer())
    const out = await classifyTier("anything", config({ mode: { kind: "off" } }), {
      fetch: fn,
      env,
      readSecret: secrets(),
    })
    expect(out).toEqual({ kind: "declined", reason: "off" })
    expect(calls).toHaveLength(0)
  })

  it("sends nothing to a refused endpoint, and says why", async () => {
    const { fn, calls } = stubFetch({ tier: "swift", confidence: 0.9 })
    const out = await classifyTier("x", config({ mode: { kind: "refused", why: "use https://" } }), {
      fetch: fn,
      env,
      readSecret: secrets(),
    })
    expect(out).toEqual({ kind: "declined", reason: "refused", detail: "use https://" })
    expect(calls).toHaveLength(0)
  })

  it("declines blank text without a request", async () => {
    const { fn, calls } = stubFetch(choiceAnswer())
    expect(await classifyTier("   \n ", config(), { fetch: fn, env, readSecret: secrets() })).toMatchObject({
      reason: "blank",
    })
    expect(calls).toHaveLength(0)
  })

  it("declines when no key is set, rather than calling unauthenticated", async () => {
    const { fn, calls } = stubFetch(choiceAnswer())
    const out = await classifyTier("fix the flaky test", config(), { fetch: fn, env: {}, readSecret: secrets() })
    expect(out).toMatchObject({ kind: "declined", reason: "no-key" })
    expect(calls).toHaveLength(0)
  })

  it("uses a key from the secrets file when the environment has none", async () => {
    const { fn, calls } = stubFetch(choiceAnswer())
    const out = await classifyTier("x", config(), { fetch: fn, env: {}, readSecret: secrets("apikey_stored") })
    expect(out).toMatchObject({ kind: "picked" })
    expect(headersOf(calls[0]).authorization).toBe("Bearer apikey_stored")
  })

  it("declines a non-2xx, a thrown fetch, and an answer that fails validation", async () => {
    const { fn: http500 } = stubFetch({}, { status: 500 })
    expect(await classifyTier("x", config(), { fetch: http500, env, readSecret: secrets() })).toMatchObject({
      reason: "failed",
      detail: "HTTP 500",
    })
    const thrower = (async () => {
      throw new Error("ECONNREFUSED")
    }) as unknown as typeof globalThis.fetch
    expect(await classifyTier("x", config(), { fetch: thrower, env, readSecret: secrets() })).toMatchObject({
      reason: "failed",
    })

    const { fn: garbage } = stubFetch({ answers: { verdict: { choice: "urgent" } } })
    expect(await classifyTier("x", config(), { fetch: garbage, env, readSecret: secrets() })).toMatchObject({
      reason: "failed",
    })
  })

  it("names a 429 as the shared pool rather than your quota, and reports retry-after without sleeping", async () => {
    const { fn } = stubFetch({}, { status: 429, headers: { "retry-after": "12" } })
    const started = Date.now()
    const out = await classifyTier("x", config(), { fetch: fn, env, readSecret: secrets() })
    expect(out).toMatchObject({ reason: "failed" })
    expect(out.kind === "declined" && out.detail).toMatch(/pool rate limit, not necessarily your quota, retry-after 12/)
    expect(Date.now() - started).toBeLessThan(1000)
  })

  it("declines — and aborts — when the endpoint outlasts the timeout", async () => {
    let aborted = false
    const slow = ((_url: string, init: RequestInit = {}) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => {
          aborted = true
          const err = new Error("aborted")
          err.name = "AbortError"
          reject(err)
        })
      })) as unknown as typeof globalThis.fetch
    const out = await classifyTier("x", config({ timeoutMs: 200 }), { fetch: slow, env, readSecret: secrets() })
    expect(out).toMatchObject({ reason: "failed" })
    expect(aborted).toBe(true)
  })

  it("declines an answer below the threshold — a wrong pre-fill costs more than none", async () => {
    const { fn } = stubFetch(choiceAnswer({ confidence: 0.44 }))
    expect(
      await classifyTier("x", config({ threshold: 0.5 }), { fetch: fn, env, readSecret: secrets() }),
    ).toMatchObject({
      kind: "declined",
      reason: "low-confidence",
    })
    const { fn: same } = stubFetch(choiceAnswer({ confidence: 0.44 }))
    expect(
      await classifyTier("x", config({ threshold: 0.4 }), { fetch: same, env, readSecret: secrets() }),
    ).toMatchObject({ kind: "picked" })
  })
})

describe("classifyTier — the request", () => {
  it("posts to the jev endpoint with the bearer token and the rubric's examples", async () => {
    const { fn, calls } = stubFetch(choiceAnswer())
    const out = await classifyTier("there's a memory leak somewhere", config(), {
      fetch: fn,
      env,
      readSecret: secrets(),
    })
    expect(out).toEqual({
      kind: "picked",
      verdict: { tier: "deep", confidence: 0.71, probabilities: { swift: 0.05, standard: 0.2, deep: 0.75 } },
    })
    const call = calls[0]
    expect(call?.url).toBe(JEV_ENDPOINT)
    expect(headersOf(call).authorization).toBe("Bearer apikey_test")
    const body = JSON.parse(String(call?.init.body))
    expect(body.state.task_text).toBe("there's a memory leak somewhere")
    expect(body.state.labelled_examples).toHaveLength(DEFAULT_TIER_RUBRIC.examples.length)
    expect(Object.keys(body.questions.verdict.criteria).sort()).toEqual(["deep", "standard", "swift"])
  })

  it("trims the prompt to the limit — a tier is decided by the opening, not the tail", async () => {
    const { fn, calls } = stubFetch(choiceAnswer())
    await classifyTier("a".repeat(PROMPT_LIMIT + 500), config(), { fetch: fn, env, readSecret: secrets() })
    expect(JSON.parse(String(calls[0]?.init.body)).state.task_text).toHaveLength(PROMPT_LIMIT)
  })

  it("sends no Authorization header when this mode has no key variable", async () => {
    const { fn, calls } = stubFetch({ tier: "swift", confidence: 0.9 })
    await classifyTier("x", config({ mode: { kind: "url", url: "https://t.internal/p" }, keyEnv: undefined }), {
      fetch: fn,
      env: { TYPESAFE_API_KEY: "jevs-key" },
      readSecret: secrets(),
    })
    expect(headersOf(calls[0])).not.toHaveProperty("authorization")
  })

  it("sends the header once this mode names its own variable", async () => {
    const { fn, calls } = stubFetch({ tier: "swift", confidence: 0.9 })
    await classifyTier("x", config({ mode: { kind: "url", url: "https://t.internal/p" }, keyEnv: "MY_TIER_KEY" }), {
      fetch: fn,
      env: { MY_TIER_KEY: "mine", TYPESAFE_API_KEY: "jevs-key" },
      readSecret: secrets(),
    })
    expect(headersOf(calls[0]).authorization).toBe("Bearer mine")
  })

  it("refuses to follow a redirect — the prompt never reaches the Location host", async () => {
    let reachedTarget = false
    const target = http.createServer((_req, res) => {
      reachedTarget = true
      res.end(JSON.stringify({ tier: "swift", confidence: 0.9 }))
    })
    await new Promise<void>((resolve) => target.listen(0, "127.0.0.1", resolve))
    const targetPort = (target.address() as AddressInfo).port
    const redirector = http.createServer((_req, res) => {
      res.writeHead(307, { location: `http://127.0.0.1:${targetPort}/elsewhere` })
      res.end()
    })
    await new Promise<void>((resolve) => redirector.listen(0, "127.0.0.1", resolve))
    const redirectorPort = (redirector.address() as AddressInfo).port
    try {
      const out = await classifyTier(
        "x",
        config({ mode: { kind: "url", url: `http://127.0.0.1:${redirectorPort}/pick` }, keyEnv: undefined }),
        { env, readSecret: secrets() },
      )
      expect(out).toMatchObject({ kind: "declined", reason: "failed" })
      expect(reachedTarget).toBe(false)
    } finally {
      redirector.close()
      target.close()
    }
  })

  it("posts a custom endpoint the one-line contract, and reads its two fields back", async () => {
    const { fn, calls } = stubFetch({ tier: "swift", confidence: 0.9 })
    const out = await classifyTier("rename the flag", config({ mode: { kind: "url", url: "https://t.internal/p" } }), {
      fetch: fn,
      env,
      readSecret: secrets(),
    })
    expect(out).toEqual({ kind: "picked", verdict: { tier: "swift", confidence: 0.9 } })
    expect(calls[0]?.url).toBe("https://t.internal/p")
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ text: "rename the flag" })
  })

  it("carries the measured question shape and nothing else", () => {
    const body = jevRequest("do the thing", "jev-latest", DEFAULT_TIER_RUBRIC)
    expect(Object.keys(body.state as object).sort()).toEqual(["labelled_examples", "task_text"])
    const verdict = (body.questions as { verdict: Record<string, unknown> }).verdict
    expect(verdict.type).toBe("choice")
    expect(Object.keys((verdict.criteria as Record<string, object>).deep).sort()).toEqual(["what", "边界"])
  })
})
