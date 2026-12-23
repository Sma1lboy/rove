export type RemovalBody =
  | "deleteBodyDir"
  | "deleteBodyTask"
  | "deleteBodyRemote"
  | "deleteBodySandbox"
  | "deleteBodySandboxOwner"
  | "deleteBodySandboxLast"

export function removalBody(
  task: { readonly id: string; readonly kind?: string; readonly machine?: string },
  sandboxes: readonly { readonly alias: string; readonly owner?: string }[],
  machinesInUse: readonly (string | undefined)[],
): RemovalBody {
  const { machine } = task
  if (!machine) return task.kind === "dir" ? "deleteBodyDir" : "deleteBodyTask"
  const box = sandboxes.find((row) => row.alias === machine)
  if (!box) return "deleteBodyRemote"
  if (box.owner) return box.owner === task.id ? "deleteBodySandboxOwner" : "deleteBodySandbox"
  return machinesInUse.includes(machine) ? "deleteBodySandbox" : "deleteBodySandboxLast"
}
