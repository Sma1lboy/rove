const PRICES = {
  claude: ["claude-opus-5-5", [4, 20, 0.2, 5], 1],
  codex: ["gpt-6.3-astra", [8, 40, 0.4, 10], 0.35],
  opencode: ["gpt-6-luna", [0.1, 0.5, 0.01, 0.125], 0.05],
} as const

const dayAgo = (n: number, now: number) => {
  const d = new Date(now)
  d.setDate(d.getDate() - n)
  const pad = (v: number) => String(v).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function demoUsageStats(now: number) {
  const rows = []
  for (let n = 41; n >= 0; n--) {
    if (n > 3 && n % 7 >= 5) continue
    const wave = 0.35 + 0.65 * Math.abs(Math.sin(n * 0.7))
    for (const [engine, [model, price, share]] of Object.entries(PRICES)) {
      if (engine === "opencode" && n % 3) continue
      const k = share * wave
      const [input, output, cacheRead, cacheWrite] = [9_000, 410_000, 118_000_000, 2_600_000].map((v) =>
        Math.round(v * k),
      ) as [number, number, number, number]
      const cost = (input * price[0] + output * price[1] + cacheRead * price[2] + cacheWrite * price[3]) / 1e6
      rows.push({
        day: dayAgo(n, now),
        engine,
        model,
        input,
        output,
        cacheRead,
        cacheWrite,
        entries: 1,
        cost,
        unpricedTokens: 0,
      })
    }
  }
  rows.push({
    day: dayAgo(2, now),
    engine: "claude",
    model: "claude-haiku-5-5",
    input: 1_200,
    output: 38_000,
    cacheRead: 4_100_000,
    cacheWrite: 90_000,
    entries: 1,
    cost: 0,
    unpricedTokens: 4_229_200,
  })
  return {
    rove: { sessions: 148, turns: 2_310, turnMs: 91_800_000, since: now - 34 * 86_400_000, linkedPrs: 37 },
    tokens: { since: dayAgo(41, now), through: dayAgo(0, now), scannedAt: now - 60_000, files: 412, rows },
    scanning: null,
    error: null,
    windowDays: 42,
    turnLimit: 10_000,
    prices: {
      asOf: "2026-12-15",
      sources: [
        { name: "Anthropic", url: "https://platform.claude.com/docs/en/about-claude/pricing" },
        { name: "OpenAI", url: "https://developers.openai.com/api/docs/pricing" },
      ],
    },
  }
}
