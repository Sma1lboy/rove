import { spawn } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { whichNow } from "@sma1lboy/rove-core/lib/node/process/which.ts"
import { VERIFY_OUTPUT_SCHEMA } from "./rubric.ts"
import type { ReviewTrail, VerifyEngineId, VerifyModelOutput, VerifyUsage } from "./types.ts"

export const VERIFY_ENGINES: readonly VerifyEngineId[] = ["codex", "claude"]

export interface EnginePickOptions {
  readonly writerVendor: string
  readonly requested?: VerifyEngineId
  readonly allowSameEngine?: boolean
  readonly which?: (cmd: string) => string | null
}

export interface EnginePickResult {
  readonly engine: VerifyEngineId
  readonly heterogeneous: boolean
}

const defaultWhich = (cmd: string): string | null => whichNow(cmd) ?? null

export function pickVerifierEngine(opts: EnginePickOptions): EnginePickResult {
  const which = opts.which ?? defaultWhich
  const writer = opts.writerVendor.toLowerCase()

  if (opts.requested) {
    if (!which(opts.requested)) {
      throw new Error(`requested verifier engine "${opts.requested}" is not installed on PATH`)
    }
    const heterogeneous = writer !== opts.requested
    if (!heterogeneous && !opts.allowSameEngine) {
      throw new Error(
        `verifier engine "${opts.requested}" matches the session writer "${writer}"; pass --allow-same-engine to override`,
      )
    }
    return { engine: opts.requested, heterogeneous }
  }

  const order: readonly VerifyEngineId[] = writer === "codex" ? ["claude", "codex"] : ["codex", "claude"]
  for (const candidate of order) {
    if (candidate === writer) continue
    if (which(candidate)) return { engine: candidate, heterogeneous: true }
  }

  if (opts.allowSameEngine) {
    for (const candidate of order) {
      if (which(candidate)) return { engine: candidate, heterogeneous: candidate !== writer }
    }
  }

  throw new Error(
    `no heterogeneous verifier engine found on PATH for writer "${writer}" (tried: ${order.filter((c) => c !== writer).join(", ")}); install codex or claude, or pass --allow-same-engine`,
  )
}

export interface SpawnedProcessResult {
  readonly exitCode: number
  readonly stdout: string
  readonly stderr: string
  readonly timedOut: boolean
}

export type CommandRunner = (spec: {
  readonly cmd: string
  readonly args: readonly string[]
  readonly cwd: string
  readonly stdin: string
  readonly timeoutMs: number
}) => Promise<SpawnedProcessResult>

export const defaultCommandRunner: CommandRunner = ({ cmd, args, cwd, stdin, timeoutMs }) =>
  new Promise((resolve, reject) => {
    const child = spawn(cmd, [...args], { cwd, stdio: ["pipe", "pipe", "pipe"] })
    const outChunks: Buffer[] = []
    const errChunks: Buffer[] = []
    let timedOut = false
    let killTimer: ReturnType<typeof setTimeout> | null = null

    const timer = setTimeout(() => {
      timedOut = true
      child.kill("SIGTERM")
      killTimer = setTimeout(() => {
        child.kill("SIGKILL")
      }, 3_000)
    }, timeoutMs)

    const clearTimers = () => {
      clearTimeout(timer)
      if (killTimer) clearTimeout(killTimer)
    }

    child.stdout.on("data", (chunk: Buffer) => outChunks.push(chunk))
    child.stderr.on("data", (chunk: Buffer) => errChunks.push(chunk))
    child.on("error", (err) => {
      clearTimers()
      reject(err)
    })
    child.on("close", (code) => {
      clearTimers()
      resolve({
        exitCode: code ?? 1,
        stdout: Buffer.concat(outChunks).toString("utf8"),
        stderr: Buffer.concat(errChunks).toString("utf8"),
        timedOut,
      })
    })
    child.stdin.write(stdin)
    child.stdin.end()
  })

export interface VerifierRunInput {
  readonly engine: VerifyEngineId
  readonly model?: string
  readonly cwd: string
  readonly prompt: string
  readonly timeoutMs?: number
  readonly runCommand?: CommandRunner
}

export interface VerifierRunResult extends ReviewTrail {
  readonly output: VerifyModelOutput
  readonly usage: VerifyUsage
  readonly elapsedMs: number
  readonly model: string | null
}

function parseCodexUsage(jsonl: string): VerifyUsage {
  let inputTokens = 0
  let cachedInputTokens = 0
  let outputTokens = 0
  for (const line of jsonl.split("\n")) {
    const trimmed = line.trim()
    if (!trimmed) continue
    try {
      const ev = JSON.parse(trimmed) as {
        type?: string
        usage?: { input_tokens?: number; cached_input_tokens?: number; output_tokens?: number }
      }
      if (ev.type === "turn.completed" && ev.usage) {
        inputTokens += Number(ev.usage.input_tokens ?? 0)
        cachedInputTokens += Number(ev.usage.cached_input_tokens ?? 0)
        outputTokens += Number(ev.usage.output_tokens ?? 0)
      }
    } catch {}
  }
  return { inputTokens, cachedInputTokens, outputTokens }
}

function parseClaudeEnvelope(rawStdout: string): {
  output: VerifyModelOutput
  usage: VerifyUsage
  model: string | null
} {
  const envelope = JSON.parse(rawStdout) as {
    structured_output?: VerifyModelOutput
    result?: string
    usage?: {
      input_tokens?: number
      cache_read_input_tokens?: number
      output_tokens?: number
    }
    modelUsage?: Record<string, unknown>
  }
  const output =
    envelope.structured_output ?? (envelope.result ? (JSON.parse(envelope.result) as VerifyModelOutput) : null)
  if (!output) {
    throw new Error("claude verifier returned no structured output")
  }
  const model = envelope.modelUsage ? (Object.keys(envelope.modelUsage)[0] ?? null) : null
  return {
    output,
    usage: {
      inputTokens: Number(envelope.usage?.input_tokens ?? 0),
      cachedInputTokens: Number(envelope.usage?.cache_read_input_tokens ?? 0),
      outputTokens: Number(envelope.usage?.output_tokens ?? 0),
    },
    model,
  }
}

export async function runVerifier(input: VerifierRunInput): Promise<VerifierRunResult> {
  const runner = input.runCommand ?? defaultCommandRunner
  const timeoutMs = input.timeoutMs ?? 180_000
  const start = Date.now()

  if (input.engine === "codex") {
    const scratch = mkdtempSync(join(tmpdir(), "rove-verify-"))
    const schemaPath = join(scratch, "schema.json")
    const outPath = join(scratch, "out.json")
    try {
      writeFileSync(schemaPath, JSON.stringify(VERIFY_OUTPUT_SCHEMA), "utf8")
      const args = [
        "exec",
        "-C",
        input.cwd,
        "-s",
        "read-only",
        "-c",
        "notify=[]",
        "--skip-git-repo-check",
        "--ephemeral",
        "--json",
        "--output-schema",
        schemaPath,
        "-o",
        outPath,
        ...(input.model ? ["-m", input.model] : []),
        "-",
      ]
      const res = await runner({ cmd: "codex", args, cwd: input.cwd, stdin: input.prompt, timeoutMs })
      if (res.timedOut) throw new Error(`codex verifier timed out after ${Math.round(timeoutMs / 1000)}s`)
      if (res.exitCode !== 0) {
        throw new Error(`codex verifier exited ${res.exitCode}: ${res.stderr.trim().slice(-300)}`)
      }
      const output = JSON.parse(readFileSync(outPath, "utf8")) as VerifyModelOutput
      return {
        output,
        usage: parseCodexUsage(res.stdout),
        elapsedMs: Date.now() - start,
        model: input.model ?? null,
      }
    } finally {
      rmSync(scratch, { recursive: true, force: true })
    }
  }

  const args = [
    "-p",
    "--permission-mode",
    "plan",
    "--no-session-persistence",
    "--output-format",
    "json",
    "--json-schema",
    JSON.stringify(VERIFY_OUTPUT_SCHEMA),
    ...(input.model ? ["--model", input.model] : []),
  ]
  const res = await runner({ cmd: "claude", args, cwd: input.cwd, stdin: input.prompt, timeoutMs })
  if (res.timedOut) throw new Error(`claude verifier timed out after ${Math.round(timeoutMs / 1000)}s`)
  if (res.exitCode !== 0) {
    throw new Error(`claude verifier exited ${res.exitCode}: ${res.stderr.trim().slice(-300)}`)
  }
  const parsed = parseClaudeEnvelope(res.stdout)
  return {
    output: parsed.output,
    usage: parsed.usage,
    elapsedMs: Date.now() - start,
    model: input.model ?? parsed.model,
  }
}
