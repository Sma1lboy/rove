import { readdirSync } from "node:fs"
import { join } from "node:path"
import { logDaemonError } from "../infra/crash-log.ts"
import { startTicker } from "../runtime/ticker.ts"
import { type AuthorDeps, authorsOf } from "./doc-authors.ts"
import { followDocs } from "./doc-follows.ts"
import { DocHistory } from "./doc-history.ts"
import { ProjectDocs } from "./project-docs.ts"

export const DEFAULT_DOCS_TICK_MS = 5_000

function projectFolders(root: string): string[] {
  try {
    return readdirSync(root, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() && !entry.name.startsWith(".") ? [join(root, entry.name)] : [],
    )
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return []
    throw err
  }
}

export async function recordDocChanges(deps: AuthorDeps): Promise<void> {
  for (const folder of projectFolders(new ProjectDocs(deps.homeDir).root)) {
    try {
      const history = DocHistory.of(folder)
      history.observe(undefined, { waitForWriters: true })
      const changes = history.unsettled()
      const authors = await authorsOf(folder, changes, deps)
      for (const [i, { version }] of changes.entries()) history.settle(version.id, authors[i] ?? { kind: "unknown" })
    } catch (err) {
      logDaemonError("doc-history", err)
    }
  }
}

export function startDocWatch(deps: AuthorDeps, tickMs = DEFAULT_DOCS_TICK_MS): () => Promise<void> {
  const deaf = followDocs()
  const stop = startTicker({ name: "doc-history", tickMs, immediate: true, run: () => recordDocChanges(deps) })
  return () => {
    deaf()
    return stop()
  }
}
