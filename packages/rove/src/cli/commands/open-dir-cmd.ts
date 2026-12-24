import { statSync } from "node:fs"
import { resolve } from "node:path"
import { expandTilde } from "@sma1lboy/rove-core/lib/node/path-home.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { pathSyntax } from "@sma1lboy/rove-daemon/path-identity.ts"

export function isPathLikeArg(arg: string): boolean {
  return (
    arg === "." ||
    arg === ".." ||
    arg.startsWith("./") ||
    arg.startsWith("../") ||
    arg.startsWith(".\\") ||
    arg.startsWith("..\\") ||
    pathSyntax(arg).isAbsolute(arg) ||
    arg.startsWith("/") ||
    arg === "~" ||
    arg.startsWith("~/") ||
    arg.startsWith("~\\")
  )
}

async function projectRootFor(dir: string): Promise<string | null> {
  const { isGitRepo, resolveRepoRoot } = await import("@sma1lboy/rove-core/state/repos/repos.ts")
  const { projectRejection } = await import("@sma1lboy/rove-core/state/repos/project-eligibility.ts")
  const top = resolveRepoRoot(dir)
  if (top !== dir) return null
  return projectRejection(top, isGitRepo, "explicit") ? null : top
}

export async function runOpenDirectory(arg: string): Promise<void> {
  const dir = resolve(process.cwd(), expandTilde(arg))
  let isDir = false
  try {
    isDir = statSync(dir).isDirectory()
  } catch {
    isDir = false
  }
  if (!isDir) {
    process.stderr.write(`${ROVE_PRODUCT_NAME}: "${arg}" is not a directory (resolved to ${dir}).\n`)
    process.exit(1)
  }
  const projectRoot = await projectRootFor(dir)
  const { withDaemonOrLocal } = await import("../runtime/orchestrator-bridge.ts")
  await withDaemonOrLocal({
    daemon: async (client) => {
      const at = projectRoot
        ? (await client.request<{ repo: string }>("project.ensure", { repo: projectRoot })).repo
        : dir
      const { taskId } = await client.request<{ taskId: string }>("task.openDir", { dir: at })
      await client.request("task.setActive", { taskId })
    },
    local: async (orch) => {
      const task = await orch.openDirectoryTask({ dir: projectRoot ? await orch.ensureProject(projectRoot) : dir })
      const { writeLastActiveTaskId } = await import("@sma1lboy/rove-core/state/sidebar/last-active.ts")
      writeLastActiveTaskId(String(task.id))
    },
  })
  const { publishRoveTerminalTitle } = await import("../../tui/lib/outer-terminal-title.ts")
  publishRoveTerminalTitle()
  const { launchTui } = await import("../onboarding/launch-tui.ts")
  await launchTui()
}
