import { MockTaskPty } from "./pty-mock"
import { PtyRegistry } from "./registry"

export interface ScriptedPtyRegistry {
  registry: PtyRegistry
  ptys: MockTaskPty[]
  last(): MockTaskPty
  failNextAcquire(message: string): void
}

export function createScriptedPtyRegistry(): ScriptedPtyRegistry {
  const ptys: MockTaskPty[] = []
  const failures: string[] = []
  const registry = new PtyRegistry((opts) => {
    const failure = failures.shift()
    if (failure !== undefined) throw new Error(failure)
    const pty = new MockTaskPty(opts)
    ptys.push(pty)
    return pty
  })
  return {
    registry,
    ptys,
    last(): MockTaskPty {
      const pty = ptys[ptys.length - 1]
      if (!pty) throw new Error("scripted pty registry: nothing acquired yet")
      return pty
    },
    failNextAcquire(message: string): void {
      failures.push(message)
    },
  }
}
