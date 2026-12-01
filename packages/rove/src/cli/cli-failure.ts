import { errorMessage } from "@sma1lboy/rove-core/lib/error-message.ts"
import { failureHint } from "../lib/failure-hint"

function debugEnabled(env: NodeJS.ProcessEnv): boolean {
  return env.ROVE_DEBUG === "1" || env.ROVE_DEBUG === "1"
}

export function failureSubject(cliName: string, argv: readonly string[]): string {
  const verb = argv[2]
  return verb && !verb.startsWith("-") && !verb.includes("/") ? `${cliName} ${verb}` : cliName
}

export function summarizeCliGitError(message: string, cwd: string): string | null {
  if (!/not a git repository/i.test(message)) return null
  return `${cwd} is not a git repository — run this inside one, or pass a repo path.`
}

export function formatCliFailure(
  err: unknown,
  opts: { cliName: string; argv: readonly string[]; cwd: string; env: NodeJS.ProcessEnv },
): string {
  const subject = failureSubject(opts.cliName, opts.argv)
  if (debugEnabled(opts.env))
    return `${subject}: ${String(err instanceof Error ? (err.stack ?? err) : err)}\n${failureHint(err, opts.cliName)}`
  const raw = errorMessage(err)
  const git = summarizeCliGitError(raw, opts.cwd)
  return `${subject}: ${git ?? `${raw}\n${failureHint(err, opts.cliName)}`}`
}
