import type { ApiRuntime } from "../verbs/types.ts"

let runtimePromise: Promise<ApiRuntime> | null = null

function loadRuntime(): Promise<ApiRuntime> {
  runtimePromise ??= import("./runtime.ts").then((m) => m.defaultApiRuntime)
  return runtimePromise
}

const loadTabs = () => import("./runtime-tabs.ts").then((m) => m.runtimeTabs)

export const lazyApiRuntime: ApiRuntime = {
  isTaskRunning: async (...args) => (await loadTabs()).isTaskRunning(...args),
  taskTabs: async (...args) => (await loadTabs()).taskTabs(...args),
  liveTaskIds: async (...args) => (await loadTabs()).liveTaskIds(...args),
  menuOption: async (...args) => (await loadTabs()).menuOption(...args),
  closeTerminalTab: async (...args) => (await loadRuntime()).closeTerminalTab(...args),
  deliverPrompt: async (...args) => (await loadRuntime()).deliverPrompt(...args),
  openTab: async (...args) => (await loadRuntime()).openTab(...args),
  launchTab: async (...args) => (await loadRuntime()).launchTab(...args),
  splitTab: async (...args) => (await loadRuntime()).splitTab(...args),
  reviveTab: async (...args) => (await loadRuntime()).reviveTab(...args),
  resolveRepoRoot: async (...args) => (await loadRuntime()).resolveRepoRoot(...args),
  isUsableRepo: async (...args) => (await loadRuntime()).isUsableRepo(...args),
  inspectRepo: async (...args) => (await loadRuntime()).inspectRepo(...args),
  isValidBranchName: async (...args) => (await loadRuntime()).isValidBranchName(...args),
  defaultVendor: async (...args) => (await loadRuntime()).defaultVendor(...args),
  readWorktreeChanges: async (...args) => (await loadRuntime()).readWorktreeChanges(...args),
  readBranchSignals: async (...args) => (await loadRuntime()).readBranchSignals(...args),
  tearDownSession: async (...args) => (await loadRuntime()).tearDownSession(...args),
  listeningPorts: async (...args) => (await loadRuntime()).listeningPorts(...args),
  measureCheckout: async (...args) => (await loadRuntime()).measureCheckout(...args),
}
