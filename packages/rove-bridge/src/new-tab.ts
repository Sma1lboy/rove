import { flag, optShellLine } from "./ops/args.ts"
import type { Args } from "./ops/types.ts"
import { BridgeError, optBool, optStr } from "./protocol.ts"

export interface NewTabRequest {
  readonly kind: "shell" | "engine"
  readonly prompt?: string
  readonly type?: string
  readonly own?: boolean
  readonly engine?: string
  readonly latest?: boolean
  readonly replaceTab?: string
}

export function newTabInvocation(
  taskId: string,
  tab: NewTabRequest,
): { readonly verb: "add" | "send" | "tab-new"; readonly argv: readonly string[] } {
  const command = tab.engine ? [flag("command", tab.engine)] : []
  if (tab.prompt === undefined && !tab.engine && tab.latest) command.push("--latest")
  if (tab.replaceTab !== undefined) {
    return {
      verb: "send",
      argv: [
        flag("task-id", taskId),
        flag("tab", tab.replaceTab),
        "--replace",
        "--plain",
        ...(tab.prompt ? [flag("prompt", tab.prompt)] : []),
        ...command,
      ],
    }
  }
  if (tab.prompt !== undefined) {
    return {
      verb: "add",
      argv: [flag("parent", taskId), "--no-worktree", flag("prompt", tab.prompt), ...command],
    }
  }
  const shell =
    tab.kind === "shell" ? [...(tab.type ? [flag("type", tab.type)] : []), ...(tab.own ? ["--own"] : [])] : []
  return { verb: "tab-new", argv: [flag("task-id", taskId), flag("kind", tab.kind), ...command, ...shell] }
}

export function newTabRequest(a: Args): NewTabRequest {
  const prompt = optStr(a, "prompt")
  const kind = optStr(a, "kind") ?? "engine"
  if (kind !== "shell" && kind !== "engine") throw new BridgeError("BAD_ARGS", "kind is shell|engine")
  const engine = optStr(a, "engine")
  const latest = optBool(a, "latest")
  const replaceTab = optStr(a, "replaceTab")
  if (kind === "shell" && (prompt !== undefined || engine !== undefined || latest || replaceTab !== undefined)) {
    throw new BridgeError("BAD_ARGS", "a shell tab takes no prompt or engine")
  }
  if (replaceTab !== undefined && !/^tab-[A-Za-z0-9-]+$/.test(replaceTab)) {
    throw new BridgeError("BAD_ARGS", "replaceTab is not a tab id")
  }
  const type = kind === "shell" ? optShellLine(a, "type") : undefined
  return {
    kind,
    prompt,
    engine,
    ...(type ? { type } : {}),
    ...(kind === "shell" && optBool(a, "own") ? { own: true } : {}),
    ...(latest ? { latest } : {}),
    ...(replaceTab ? { replaceTab } : {}),
  }
}
