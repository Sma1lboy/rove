import { execFile } from "node:child_process"

export interface RunResult {
  readonly ok: boolean
  readonly stdout: string
  readonly stderr: string
  readonly error?: string
}

export function runAsync(
  cmd: string,
  args: readonly string[],
  opts: {
    readonly cwd?: string
    readonly timeoutMs?: number
    readonly env?: NodeJS.ProcessEnv
    readonly input?: string
  } = {},
): Promise<RunResult> {
  return new Promise((resolve) => {
    const child = execFile(
      cmd,
      [...args],
      { cwd: opts.cwd, env: opts.env, timeout: opts.timeoutMs, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
      (err, stdout, stderr) => {
        const ran = !err || typeof err.code === "number"
        resolve({ ok: !err, stdout: stdout ?? "", stderr: stderr ?? "", ...(ran ? {} : { error: err.message }) })
      },
    )
    if (opts.input === undefined) return
    child.stdin?.on("error", () => {})
    child.stdin?.end(opts.input)
  })
}
