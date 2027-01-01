export interface EngineChip {
  readonly id: string
  readonly name: string
  readonly login?: "unknown"
  readonly signIn?: string
}

export interface Lack {
  readonly id: "git" | "node"
  readonly needs: "agents" | "worktrees"
  readonly how: "install" | "terminal" | "window" | "self"
  readonly command?: string
  readonly system?: "nixos" | "immutable" | "unknown"
  readonly running?: boolean
}

export interface WelcomeEnv {
  readonly engines: readonly EngineChip[]
  readonly signedOut: readonly EngineChip[]
  readonly git: boolean
  readonly appleGit?: boolean
  readonly missing?: readonly Lack[]
  readonly start: { readonly repo: string } | null
}

export type Have = "ready" | "out" | "none"
export type Stage = "blocked" | "install" | "busy" | "failed" | "signin" | "signing" | "ready" | "lack" | "done"

export const LACK_NAME = { git: "git", node: "Node.js" } as const

export const lacksOf = (env: WelcomeEnv): readonly Lack[] =>
  env.missing ??
  (env.appleGit
    ? [{ id: "git", needs: "worktrees", how: "window" }]
    : env.git
      ? []
      : [{ id: "git", needs: "worktrees", how: "self" }])

export const haveOf = (env: WelcomeEnv, id: string): Have =>
  env.engines.some((e) => e.id === id) ? "ready" : env.signedOut.some((e) => e.id === id) ? "out" : "none"

export const firstAgent = (env: WelcomeEnv): string => env.engines[0]?.id ?? env.signedOut[0]?.id ?? "claude"

export function stageOf(at: {
  readonly have: Have
  readonly lacks: readonly Lack[]
  readonly began: boolean
  readonly signing: boolean
  readonly busy: boolean
  readonly broke: boolean
}): Stage {
  if (at.have === "ready") return at.began ? (at.lacks.length > 0 ? "lack" : "done") : "ready"
  if (at.have === "out") return at.signing ? "signing" : "signin"
  if (at.busy) return "busy"
  if (at.lacks.some((lack) => lack.needs === "agents")) return "blocked"
  return at.broke ? "failed" : "install"
}

export const clock = (ms: number): string =>
  `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`

export const offline = (raw: string): boolean => /resolve host|network|ENOTFOUND|timed? ?out|ECONN/i.test(raw)

export function hostOf(command: string | null | undefined): string | undefined {
  const url = command?.match(/https?:\/\/[^\s'"|]+/)?.[0]
  return url && URL.canParse(url) ? new URL(url).host : undefined
}
