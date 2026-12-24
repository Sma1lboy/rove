import type { ExecHost } from "./exec-host.ts"

export class ConnectionLostError extends Error {
  readonly code = "CHECKPOINT_UNREACHABLE"
  constructor(said: string) {
    super(
      `CHECKPOINT_UNREACHABLE: the connection to the computer this session runs on was lost; try again once it can be reached${said ? ` (${said})` : ""}`,
    )
    this.name = "ConnectionLostError"
  }
}

export const unlessLost =
  <T>(otherwise: T) =>
  (err: unknown): T => {
    if (err instanceof ConnectionLostError) throw err
    return otherwise
  }

const MOST = 4
const UNANSWERED = new Set([-1, 255, 137, 143])
const shared = new WeakMap<ExecHost, ExecHost>()

export function alreadyFew(few: ExecHost): ExecHost {
  shared.set(few, few)
  return few
}

export function fewAtOnce(exec: ExecHost): ExecHost {
  if (!exec.isRemote) return exec
  const had = shared.get(exec)
  if (had) return had
  let running = 0
  const line: (() => void)[] = []
  const run: ExecHost["run"] = async (argv, opts) => {
    if (running < MOST) running++
    else await new Promise<void>((next) => line.push(next))
    try {
      const out = await exec.run(argv, { ...opts, tellLost: true })
      if (UNANSWERED.has(out.exitCode)) throw new ConnectionLostError(out.stderr.trim())
      return out
    } finally {
      const next = line.shift()
      if (next) next()
      else running--
    }
  }
  const few = Object.create(exec, { run: { value: run } }) as ExecHost
  shared.set(exec, few)
  return alreadyFew(few)
}
