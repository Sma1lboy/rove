export const REMOTE_WORKTREE_UNSUPPORTED = "REMOTE_WORKTREE_UNSUPPORTED"

interface SshTask {
  readonly title?: string
  readonly repo?: string
  readonly worktreePath?: string | null
}

export function sshComputerOf(repo: string | undefined): string | undefined {
  return repo?.startsWith("ssh://") ? repo.slice("ssh://".length).split("/")[0] : undefined
}

export function sshRefusal(task: SshTask, what: string): string | undefined {
  const computer = sshComputerOf(task.repo)
  if (!computer) return undefined
  const where = `${computer}${task.worktreePath ? `, in ${task.worktreePath}` : ""}`
  return `${what} does not support a session of an ssh:// project. The code of "${task.title ?? ""}" is on ${where}: do it on that computer. Nothing was done here`
}

export function refuseSshSession(task: SshTask, what: string, code = REMOTE_WORKTREE_UNSUPPORTED): void {
  const refusal = sshRefusal(task, what)
  if (refusal) throw new Error(`${code}: ${refusal}`)
}
