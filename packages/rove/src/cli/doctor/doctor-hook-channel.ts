import type { HookConfigIssue } from "@sma1lboy/rove-core/engine/hooks/hook-config-check.ts"

interface InspectTabEntry {
  readonly source?: string
}

export interface HookChannelInput {
  readonly tabs: Readonly<Record<string, Readonly<Record<string, InspectTabEntry>>>>
  readonly socketPath: string
  readonly configIssues?: readonly HookConfigIssue[]
}

export type HookChannelVerdict =
  | { readonly kind: "no-tabs" }
  | { readonly kind: "live"; readonly hookTabs: number; readonly totalTabs: number }
  | { readonly kind: "down"; readonly totalTabs: number }

export function classifyHookChannel(input: HookChannelInput): HookChannelVerdict {
  let total = 0
  let hooked = 0
  for (const tabs of Object.values(input.tabs)) {
    for (const entry of Object.values(tabs)) {
      total++
      if (entry.source === "hook") hooked++
    }
  }
  if (total === 0) return { kind: "no-tabs" }
  if (hooked === 0) return { kind: "down", totalTabs: total }
  return { kind: "live", hookTabs: hooked, totalTabs: total }
}

export function hookChannelDoctorLines(
  verdict: HookChannelVerdict,
  input: Pick<HookChannelInput, "socketPath" | "configIssues">,
  cliName: string,
): string[] {
  const configLines = (input.configIssues ?? []).flatMap((issue) => [
    `         ⚠ hook install skipped: ${issue.file}`,
    `           ${issue.reason} — fix the file, then relaunch Rove`,
  ])
  if (verdict.kind === "no-tabs") return ["hooks:   — no engine tabs yet (nothing to check)", ...configLines]
  if (verdict.kind === "live") {
    return [
      `hooks:   ✓ engine hook channel live (${verdict.hookTabs}/${verdict.totalTabs} tab(s) hook-sourced)`,
      ...configLines,
    ]
  }
  const out = [
    `hooks:   ✗ NO hook events reaching the daemon (0/${verdict.totalTabs} tab(s) hook-sourced)`,
    "         badges fall back to a ~10s poll, so activity looks seconds late",
    `         daemon socket: ${input.socketPath}`,
    ...configLines,
  ]
  out.push(
    `         → compare with an engine tab's own path: \`ps eww -p <engine-pid> | tr " " "\\n" | grep DAEMON_SOCKET_PATH\``,
    `         → restart the engine tabs (they may hold a stale socket path), or run \`${cliName} daemon restart\``,
    `         → debug one hook directly: \`ROVE_HOOK_DEBUG=1 echo '{}' | ${cliName} hook turn-start --engine claude\``,
  )
  return out
}
