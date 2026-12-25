import { installTooltips } from "@sma1lboy/rove-ui/tooltip.ts"
import { useEffect } from "react"

const NAMES = [
  "Refunds",
  "Refunds round to the cent in every currency we settle",
  "结算页在所有币种下把退款金额四舍五入到分",
  "Export 导出 CSV 时保留 UTF-8 BOM 和千分位",
]

export default function TooltipOnlyWhenCut() {
  useEffect(installTooltips, [])
  return (
    <ul className="m-0 flex w-56 list-none flex-col gap-0.5 p-0">
      {NAMES.map((name) => (
        <li key={name} className="flex min-h-8 items-center rounded-item px-2.5 hover:bg-accent">
          <span className="min-w-0 truncate font-medium" data-tip={name} data-tip-cut="">
            {name}
          </span>
        </li>
      ))}
    </ul>
  )
}
