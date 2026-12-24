import type { ExecHost } from "./exec-host.ts"

const MOST = 4
const shared = new WeakMap<ExecHost, ExecHost>()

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
      return await exec.run(argv, opts)
    } finally {
      const next = line.shift()
      if (next) next()
      else running--
    }
  }
  const few = Object.create(exec, { run: { value: run } }) as ExecHost
  shared.set(exec, few)
  return few
}
