import { isValidEnvVarName } from "@sma1lboy/rove-daemon/daemon/automations/automation-env.ts"
import { ApiError, type FlagSpec, type VerbContext } from "../verbs/types.ts"

export const SCRUB_ENV_FLAG: FlagSpec = {
  name: "scrub-env",
  type: "bool",
  description:
    "Strip common sensitive credential env vars (*_SECRET*, *_TOKEN*, *_API_KEY*, *_PASSWORD*, *_PRIVATE_KEY*, AWS_*, GITHUB_TOKEN, GH_TOKEN, OPENAI_API_KEY, ANTHROPIC_API_KEY, etc.) from precheck, --script, and routine session launches while keeping safe baseline vars (PATH, HOME, USER, SHELL, LANG, TERM) and operational ROVE_* vars. Off by default; internal Rove auth tokens and webhook secrets are always protected.",
}

export const ENV_ALLOW_FLAG: FlagSpec = {
  name: "env-allow",
  type: "csv",
  placeholder: "VAR1,VAR2",
  description:
    "Comma-separated exact environment variable names to keep when --scrub-env is enabled (takes precedence over scrub patterns). '' on update clears the allowlist.",
}

export const ENV_ISOLATION_CREATE_FLAGS: readonly FlagSpec[] = [SCRUB_ENV_FLAG, ENV_ALLOW_FLAG]

export const ENV_ISOLATION_UPDATE_FLAGS: readonly FlagSpec[] = [
  { ...SCRUB_ENV_FLAG, placeholder: "BOOL" },
  ENV_ALLOW_FLAG,
]

export function envAllowPayload(ctx: VerbContext): { envAllow?: string[] | null } {
  if (!ctx.args.present("env-allow")) return {}
  const raw = ctx.args.str("env-allow")
  if (raw === undefined) return { envAllow: null }
  const parts = raw
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
  if (parts.length === 0) {
    throw new ApiError("--env-allow must list at least one env var name (e.g. GITHUB_TOKEN,AWS_REGION)", "BAD_FLAG")
  }
  const seen = new Set<string>()
  for (const part of parts) {
    if (!isValidEnvVarName(part)) {
      throw new ApiError(
        `--env-allow entry "${part}" is not a valid environment variable name (use letters, digits, underscores, not starting with a digit)`,
        "BAD_FLAG",
      )
    }
    seen.add(part)
  }
  return { envAllow: [...seen] }
}
