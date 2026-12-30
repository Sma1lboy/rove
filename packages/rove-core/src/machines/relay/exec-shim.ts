import { mkdirSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { homeDir } from "../../env.ts"
import { roveCliInvocation } from "../../lib/node/process/invocation.ts"
import { quoteShellArgv } from "../../lib/pure/shell-command.ts"
import { type MachineConfig, isRelayMachine } from "../registry.ts"
import { machineSshArgs, sandboxExecShim } from "../ssh-args.ts"
import { isWindowsMachine } from "../windows-remote.ts"

export function machineExecArgv(alias: string, config: MachineConfig, home = homeDir()): string[] {
  if (!isRelayMachine(config)) return machineSshArgs(alias, config, { home, mux: !isWindowsMachine(config) })
  const shim = sandboxExecShim(alias, home)
  mkdirSync(dirname(shim), { recursive: true, mode: 0o700 })
  writeFileSync(
    shim,
    `#!/bin/sh\nexec ${quoteShellArgv([...roveCliInvocation({ sameInstall: true }), "machine", "exec"])} "$@"\n`,
    { mode: 0o700 },
  )
  return [shim, `--pairing=${config.relay?.id ?? ""}`, alias]
}
