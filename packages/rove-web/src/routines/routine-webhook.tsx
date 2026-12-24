import { routineWebhookPath } from "@sma1lboy/rove-core/automations/automation-trigger-core.ts"
import { t } from "../i18n/index.ts"
import { relayed } from "../relay/relay-transport.ts"
import { CopyButton } from "../ui/controls/copy-button.tsx"

export function WebhookAddress({ id }: { id: string }) {
  const reachable = !relayed && location.protocol === "https:"
  const address = `${reachable ? location.origin : ""}${routineWebhookPath(id)}`
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="min-w-0 flex-1">
        <span className="block font-mono text-meta break-all">{address}</span>
        {!reachable && <span className="block text-meta text-muted-foreground">{t("routineForm.webhookPath")}</span>}
      </span>
      <CopyButton text={address} label={t("routineForm.copyWebhook")} />
    </span>
  )
}
