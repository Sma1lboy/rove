import { existsSync, readFileSync } from "node:fs"
import { homeDir } from "../../env.ts"
import { quoteShellArg } from "../../lib/pure/shell-command.ts"
import { type MachineEntry, listMachines, sshTargetOf } from "../registry.ts"
import { machineExecArgv } from "../relay/exec-shim.ts"
import { readRemoteWorkspace, remoteLinksOn, rshPath, rxPath, writeAtomic } from "../remote-workspace.ts"
import { isWindowsMachine } from "../windows-remote.ts"
import { windowsRshScript, windowsRxScript } from "./rx.ts"

const FOR_CMD = /-gt 7000 \]/

export function renewWindowsLinks(home = homeDir(), machines: readonly MachineEntry[] = listMachines()): void {
  for (const machine of machines) {
    if (machine.relay || !isWindowsMachine(machine)) continue
    const ssh = machineExecArgv(machine.alias, machine, home)
    for (const dir of remoteLinksOn(machine.alias, home)) {
      const ws = readRemoteWorkspace(dir)
      if (!ws || !existsSync(rxPath(dir))) continue
      const old = readFileSync(rxPath(dir), "utf8")
      const script = windowsRxScript(ssh, ws.path, FOR_CMD.test(old))
      if (old === script || !old.includes(quoteShellArg(sshTargetOf(machine)))) continue
      writeAtomic(rxPath(dir), script, 0o755)
      writeAtomic(rshPath(dir), windowsRshScript(ssh, ws.path), 0o755)
    }
  }
}
