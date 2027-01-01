import { t } from "../../i18n/index.ts"

const KNOWN = ["claude", "codex", "copilot", "kimi"] as const
type Known = (typeof KNOWN)[number]
const TINT: Partial<Record<string, string>> = { claude: "#D97757", kimi: "#1783FF", omp: "#f97316" }

const known = (id: string): id is Known => (KNOWN as readonly string[]).includes(id)

export const tintOf = (id: string): string | undefined => TINT[id]

export const accountOf = (id: string, name: string): string =>
  known(id) ? t(`firstRun.account.${id}`) : t("firstRun.account.other", { name })

export function sourceOf(id: string, host: string | undefined): string | undefined {
  if (!host) return undefined
  return known(id) ? t("firstRun.from", { maker: t(`firstRun.maker.${id}`), host }) : t("firstRun.fromHost", { host })
}
