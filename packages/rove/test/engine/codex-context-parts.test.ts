import { appendFile, mkdir, mkdtemp, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { codexContextParts } from "@sma1lboy/rove-core/engine/adapters/codex-local/context-parts.ts"
import { estimateTokens } from "@sma1lboy/rove-core/engine/history/token-estimate.ts"
import { afterEach, expect, test, vi } from "vitest"

afterEach(() => vi.unstubAllEnvs())

const prose = (words: number) => Array.from({ length: words }, (_, i) => `word${"abc"[i % 3]}`).join(" ")

async function session(o: { reported: (estimate: number) => number; image?: boolean }) {
  const root = await mkdtemp(path.join(tmpdir(), "rove-codex-parts-"))
  const home = path.join(root, "codex")
  const repo = path.join(root, "repo")
  await mkdir(home)
  await mkdir(repo)
  vi.stubEnv("CODEX_HOME", home)
  const shared = `Shared rules. ${prose(300)}`
  const project = `Project rules. ${prose(900)}`
  await writeFile(path.join(home, "AGENTS.md"), `${shared}\n`)
  await writeFile(path.join(repo, "AGENTS.md"), `${project}\n`)
  await writeFile(path.join(home, "config.toml"), '[mcp_servers.my-chrome]\nurl = "http://localhost"\n')
  const tools = [
    { type: "namespace", name: "functions", description: prose(400), tools: [] },
    { type: "namespace", name: "mcp__my_chrome", description: prose(1200), tools: [{ name: "a" }, { name: "b" }] },
    { type: "namespace", name: "mcp__bundled", description: prose(50), tools: [{ name: "c" }] },
  ]
  const skills = [
    "<skills_instructions>",
    "- `r0` = `/skills`",
    `- big: ${prose(200)} (file: r0/big/SKILL.md)`,
    "- small: Does one thing. (file: r0/small/SKILL.md)",
    "</skills_instructions>",
  ].join("\n")
  const system = `You are Codex. ${prose(500)}`
  const rules = `# AGENTS.md instructions for ${repo}\n\n<INSTRUCTIONS>\n${shared}\n\n--- project-doc ---\n\n${project}\n</INSTRUCTIONS>`
  const estimate = [system, skills, rules, "fix it", ...tools.map((tool) => JSON.stringify(tool))]
    .map(estimateTokens)
    .reduce((a, b) => a + b, 0)
  const item = (payload: object) => JSON.stringify({ type: "response_item", payload })
  const said = (role: string, ...content: object[]) => item({ type: "message", role, content })
  const text = (value: string) => ({ type: "input_text", text: value })
  const file = path.join(root, "rollout.jsonl")
  await writeFile(
    file,
    [
      item({ type: "additional_tools", role: "developer", tools }),
      said("developer", text(system), text(skills)),
      said("user", text(rules)),
      said("user", text("fix it"), ...(o.image ? [{ type: "input_image", image_url: "data:" }] : [])),
      said("assistant", text(prose(4000))),
      JSON.stringify({
        type: "event_msg",
        payload: {
          type: "token_count",
          info: { total_token_usage: {}, last_token_usage: { input_tokens: o.reported(estimate) } },
        },
      }).replace('"total_token_usage":{}', '"total_token_usage":{"input_tokens":1,"output_tokens":1}'),
    ].join("\n"),
  )
  return { file, home, repo }
}

test("a Codex session's opening records become estimated parts that add up to the engine's total", async () => {
  const { file, home, repo } = await session({ reported: (n) => n })
  const read = await codexContextParts(file, 50_000)
  expect(read.context_parts_estimated).toBe(true)
  expect(read.context_parts?.map((part) => part.key)).toEqual([
    "system_prompt",
    "system_tools",
    "mcp_tools",
    "skills",
    "memory_files",
    "messages",
  ])
  expect(read.context_parts?.reduce((sum, part) => sum + part.tokens, 0)).toBe(50_000)
  expect(read.context_costs?.map(({ kind, name, count, path }) => ({ kind, name, count, path }))).toEqual([
    { kind: "mcp", name: "my_chrome", count: 2, path: path.join(home, "config.toml") },
    { kind: "file", name: path.join(repo, "AGENTS.md"), count: undefined, path: path.join(repo, "AGENTS.md") },
    { kind: "file", name: path.join(home, "AGENTS.md"), count: undefined, path: path.join(home, "AGENTS.md") },
    { kind: "skills", name: "skills", count: 2, path: undefined },
    { kind: "mcp", name: "bundled", count: 1, path: undefined },
  ])
  expect(read.context_costs?.find((cost) => cost.kind === "skills")?.items?.[0]).toMatchObject({
    name: "big",
    path: "/skills/big/SKILL.md",
  })
})

test("a record that does not explain the engine's first total shows no parts", async () => {
  expect(await codexContextParts((await session({ reported: (n) => n * 2 })).file, 50_000)).toEqual({})
  expect(await codexContextParts((await session({ reported: (n) => n / 2 })).file, 50_000)).toEqual({})
})

test("an image in the first message is unmeasured, so a larger first total is still explained", async () => {
  const { file } = await session({ reported: (n) => n * 2, image: true })
  expect((await codexContextParts(file, 50_000)).context_parts).toBeDefined()
})

test("a conversation smaller than its opening shows no parts", async () => {
  const { file } = await session({ reported: (n) => n })
  expect(await codexContextParts(file, 10)).toEqual({})
})

test("an MCP server that connects after the first answer joins the breakdown", async () => {
  const { file } = await session({ reported: (n) => n })
  await codexContextParts(file, 50_000)
  const tools = [{ type: "namespace", name: "mcp__slow", description: prose(100), tools: [{ name: "a" }] }]
  await appendFile(
    file,
    `\n${JSON.stringify({ type: "response_item", payload: { type: "additional_tools", role: "developer", tools } })}`,
  )
  const read = await codexContextParts(file, 50_000)
  expect(read.context_costs?.map((cost) => cost.name)).toContain("slow")
  expect(read.context_parts?.reduce((sum, part) => sum + part.tokens, 0)).toBe(50_000)
})
