import { createInterface } from "node:readline"
import { t } from "@sma1lboy/rove-core/i18n/index.ts"

export type DoctorFix =
  | {
      readonly kind: "run"
      readonly id: string
      readonly label: string
      readonly command: readonly string[]
      readonly why: string
    }
  | {
      readonly kind: "manual"
      readonly id: string
      readonly label: string
      readonly action: string
      readonly why: string
    }

type DaemonRestartReason = "daemonStale" | "daemonDown" | "hooksDown" | "inspectStale"

export function daemonRestartFix(cliName: string, reason: DaemonRestartReason): DoctorFix {
  return {
    kind: "run",
    id: "daemon-restart",
    label: t(`doctor.fix.${reason}`),
    command: [cliName, "daemon", "restart"],
    why: t("doctor.fix.daemonRestartWhy"),
  }
}

export function skillInstallFix(installCommand: string, stale: boolean): DoctorFix {
  return {
    kind: "run",
    id: "skill-install",
    label: t(stale ? "doctor.fix.skillStale" : "doctor.fix.skillMissing"),
    command: installCommand.split(" "),
    why: t("doctor.fix.skillInstallWhy"),
  }
}

type ResetReason = "resetDaemonWedged" | "resetPty" | "resetLegacy"

export function resetManualFix(cliName: string, reason: ResetReason): DoctorFix {
  return {
    kind: "manual",
    id: `reset:${reason}`,
    label: t(`doctor.fix.${reason}`),
    action: `${cliName} reset`,
    why: t("doctor.fix.resetWhy"),
  }
}

export function handoffManualFix(cliName: string): DoctorFix {
  return {
    kind: "manual",
    id: "pty-handoff",
    label: t("doctor.fix.ptyStale"),
    action: `${cliName} pty-host handoff`,
    why: t("update.followUp.hostRefused", { cli: cliName }),
  }
}

export function killOrphansManualFix(cliName: string, count: number): DoctorFix {
  return {
    kind: "manual",
    id: "kill-orphans",
    label: t("doctor.fix.orphans", { count }),
    action: `${cliName} doctor --kill-orphans`,
    why: t("doctor.fix.orphansWhy"),
  }
}

export function engineTabsManualFix(): DoctorFix {
  return {
    kind: "manual",
    id: "engine-tabs",
    label: t("doctor.fix.engineTabs"),
    action: t("doctor.fix.engineTabsAction"),
    why: t("doctor.fix.engineTabsWhy"),
  }
}

export function reinstallManualFix(): DoctorFix {
  return {
    kind: "manual",
    id: "reinstall",
    label: t("doctor.fix.staleInstall"),
    action: t("doctor.fix.staleInstallAction"),
    why: t("doctor.fix.staleInstallWhy"),
  }
}

export function spawnHelperFix(paths: readonly string[]): DoctorFix {
  return {
    kind: "run",
    id: "spawn-helper-chmod",
    label: t("doctor.fix.spawnHelper"),
    command: ["chmod", "755", ...paths],
    why: t("doctor.fix.spawnHelperWhy"),
  }
}

type HumanOnlyReason = "git" | "noEngine" | "noEngineLogin" | "windowsNode" | "staleBun"

export function humanOnlyFix(
  reason: HumanOnlyReason,
  vars?: Record<string, string>,
  platform: NodeJS.Platform = process.platform,
): DoctorFix {
  const action = reason === "git" && platform === "darwin" ? "gitActionMac" : `${reason}Action`
  return {
    kind: "manual",
    id: reason,
    label: t(`doctor.fix.${reason}`),
    action: t(`doctor.fix.${action}`, vars),
    why: t("doctor.fix.humanOnlyWhy"),
  }
}

export function noEngineFix(signedOut: readonly string[]): DoctorFix {
  return signedOut.length > 0 ? humanOnlyFix("noEngineLogin", { list: signedOut.join(", ") }) : humanOnlyFix("noEngine")
}

export function noEngineAction(signedOut: readonly string[]): string {
  return signedOut.length > 0
    ? t("doctor.fix.noEngineLoginAction", { list: signedOut.join(", ") })
    : t("doctor.fix.noEngineAction")
}

export function dedupeFixes(fixes: readonly DoctorFix[]): DoctorFix[] {
  const seen = new Set<string>()
  return fixes.filter((fix) => {
    if (seen.has(fix.id)) return false
    seen.add(fix.id)
    return true
  })
}

export interface FixRuntime {
  readonly confirm: (question: string) => Promise<boolean>
  readonly exec: (command: readonly string[]) => Promise<number>
  readonly out: (line: string) => void
  readonly interactive: boolean
}

export async function applyFixes(collected: readonly DoctorFix[], rt: FixRuntime): Promise<void> {
  const fixes = dedupeFixes(collected)
  if (fixes.length === 0) {
    rt.out("")
    rt.out(t("doctor.fix.none"))
    return
  }
  const runnable = fixes.filter((fix) => fix.kind === "run")
  if (runnable.length > 0) {
    rt.out("")
    rt.out(t("doctor.fix.header"))
    for (const fix of runnable) {
      rt.out(`  ${fix.label}`)
      rt.out(`    ${t("doctor.fix.willRun", { command: fix.command.join(" ") })}`)
      rt.out(`    ${fix.why}`)
      if (!rt.interactive) continue
      if (!(await rt.confirm(`    ${t("doctor.fix.confirmPrompt")}`))) {
        rt.out(`    ${t("doctor.fix.skipped")}`)
        continue
      }
      const code = await rt.exec(fix.command)
      rt.out(code === 0 ? `    ${t("doctor.fix.done")}` : `    ${t("doctor.fix.failed", { code })}`)
    }
    if (!rt.interactive) rt.out(`  ${t("doctor.fix.nonInteractive")}`)
  }
  const manual = fixes.filter((fix) => fix.kind === "manual")
  if (manual.length > 0) {
    rt.out("")
    rt.out(t("doctor.fix.manualHeader"))
    for (const fix of manual) {
      rt.out(`  ${fix.label}`)
      rt.out(`    → ${fix.action}`)
      rt.out(`    ${fix.why}`)
    }
  }
}

async function confirmTty(question: string): Promise<boolean> {
  const readline = createInterface({ input: process.stdin, output: process.stdout })
  try {
    const answer = await new Promise<string>((resolve) => readline.question(question, resolve))
    return answer.trim().toLowerCase() === "y" || answer.trim().toLowerCase() === "yes"
  } finally {
    readline.close()
  }
}

async function execInherited(command: readonly string[]): Promise<number> {
  try {
    const proc = Bun.spawn([...command], { stdin: "inherit", stdout: "inherit", stderr: "inherit" })
    return await proc.exited
  } catch {
    return 127
  }
}

export function defaultFixRuntime(): FixRuntime {
  return {
    confirm: confirmTty,
    exec: execInherited,
    out: (line) => console.log(line),
    interactive: process.stdin.isTTY === true,
  }
}
