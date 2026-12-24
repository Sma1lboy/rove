import { existsSync } from "node:fs"
import { join } from "node:path"
import {
  REPO_CONFIG_DIRS,
  isNonEmptyRepoFile,
  readFirstNonEmptyRepoFile,
} from "@sma1lboy/rove-core/lib/node/repo-config-file.ts"
import { getRepoInitOverride } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { type ObservedLanguage, detectLanguage } from "@sma1lboy/rove-daemon/prompts/observed-language.ts"

export interface ResolvedRepoInit {
  readonly initScript?: string
  readonly initPrompt?: string
}

type FirstEngineMessageSource = "repo-init" | "explicit"

interface FirstEngineMessage {
  readonly text: string
  readonly source: FirstEngineMessageSource
}

export interface EngineLaunchInit {
  readonly initScript?: string
  readonly firstMessage?: FirstEngineMessage
}

export type PromptDeliveryIntent =
  | { readonly kind: "repo-init" }
  | { readonly kind: "explicit"; readonly prompt: string }
  | { readonly kind: "new-task"; readonly prompt: string }
  | { readonly kind: "none" }

const LOCKFILE_DEPENDENCY_DIRS = [
  ["bun.lock", "node_modules"],
  ["bun.lockb", "node_modules"],
  ["package-lock.json", "node_modules"],
  ["yarn.lock", "node_modules"],
  ["pnpm-lock.yaml", "node_modules"],
  ["Cargo.lock", "target"],
  ["poetry.lock", ".venv"],
  ["uv.lock", ".venv"],
] as const

export function missingDependenciesCoda(worktreePath: string, language?: ObservedLanguage): string | undefined {
  const missing = new Set<string>()
  for (const [lockfile, dependencyDir] of LOCKFILE_DEPENDENCY_DIRS) {
    if (!existsSync(join(worktreePath, lockfile))) continue
    if (existsSync(join(worktreePath, dependencyDir))) continue
    missing.add(dependencyDir)
  }
  if (missing.size === 0) return undefined
  const dirs = [...missing].join(", ")
  if (language === "zh") {
    return `补充：这个 worktree 没有装依赖（仓库里有 lockfile，但 ${dirs} 不存在）。在相信任何构建 / 测试结果之前，先跑一遍本仓库的安装步骤——这里的失败多半是因为没装依赖，而不是代码回归。如果这个仓库每次都需要装，可以考虑加一个 \`.rove/init.sh\`。`
  }
  return `PS: this worktree has no installed dependencies (${dirs} missing beside a committed lockfile). Run the repo's install step before trusting build/test results — a failure here is most likely the missing install, not a regression. If this repo always needs one, consider adding \`.rove/init.sh\`.`
}

const INIT_SCRIPT_FILENAME = "init.sh"
const INIT_PROMPT_FILENAME = "init-prompt.md"

function repoFileScript(worktreePath: string): string | undefined {
  for (const dir of REPO_CONFIG_DIRS) {
    if (existsSync(join(worktreePath, dir, INIT_SCRIPT_FILENAME))) return `sh ${dir}/${INIT_SCRIPT_FILENAME}`
  }
  return undefined
}

function repoFilePrompt(worktreePath: string): string | undefined {
  return readFirstNonEmptyRepoFile(worktreePath, INIT_PROMPT_FILENAME)
}

export interface RepoInitSource {
  readonly rel: string
  readonly present: boolean
  readonly effective: boolean
}

export function describeRepoInitSources(repoRoot: string): {
  script: readonly RepoInitSource[]
  prompt: readonly RepoInitSource[]
} {
  const describe = (filename: string, counts: (absolute: string) => boolean): RepoInitSource[] => {
    let taken = false
    return REPO_CONFIG_DIRS.map((dir) => {
      const absolute = join(repoRoot, dir, filename)
      const effective = !taken && counts(absolute)
      if (effective) taken = true
      return { rel: `${dir}/${filename}`, present: existsSync(absolute), effective }
    })
  }
  return {
    script: describe(INIT_SCRIPT_FILENAME, existsSync),
    prompt: describe(INIT_PROMPT_FILENAME, isNonEmptyRepoFile),
  }
}

export function resolveRepoInit(repoRoot: string, worktreePath: string): ResolvedRepoInit {
  const override = repoRoot ? getRepoInitOverride(repoRoot) : {}
  const initScript = repoFileScript(worktreePath) ?? override.initScript
  const initPrompt = repoFilePrompt(worktreePath) ?? override.initPrompt
  return {
    initScript: initScript && initScript.trim().length > 0 ? initScript : undefined,
    initPrompt: initPrompt && initPrompt.trim().length > 0 ? initPrompt : undefined,
  }
}

function firstMessageFor(
  intent: PromptDeliveryIntent,
  init: ResolvedRepoInit,
  worktreePath: string,
): FirstEngineMessage | undefined {
  if (intent.kind === "none") return undefined
  if (intent.kind === "explicit") return { source: "explicit", text: intent.prompt }
  if (intent.kind === "new-task") {
    const deps = init.initScript
      ? undefined
      : missingDependenciesCoda(worktreePath, detectLanguage(intent.prompt) ?? undefined)
    return {
      source: "explicit",
      text: [intent.prompt, deps].filter(Boolean).join("\n\n"),
    }
  }
  const text = init.initPrompt?.trim()
  return text ? { source: "repo-init", text } : undefined
}

export function resolveEngineLaunchInit(
  repoRoot: string,
  worktreePath: string,
  intent: PromptDeliveryIntent = { kind: "repo-init" },
): EngineLaunchInit {
  const init = resolveRepoInit(repoRoot, worktreePath)
  return {
    initScript: init.initScript,
    firstMessage: firstMessageFor(intent, init, worktreePath),
  }
}
