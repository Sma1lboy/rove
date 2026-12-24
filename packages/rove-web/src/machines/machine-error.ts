import { t } from "../i18n/index.ts"

const TEXT: Readonly<Record<string, string>> = {
  MACHINE_UNREACHABLE: "machines.error.unreachable",
  MACHINE_NO_ANSWER: "machines.error.noAnswer",
  MACHINE_VERSION_SKEW: "machines.error.tooOld",
  MACHINE_INBOUND_DENIED: "machines.error.denied",
  INBOUND_DENIED: "machines.error.denied",
  MACHINE_UNSUPPORTED: "machines.error.unsupported",
}

export function machineErrorText(code: string, machine: unknown): string | undefined {
  const key = TEXT[code]
  return key && typeof machine === "string" ? t(key, { machine }) : undefined
}
