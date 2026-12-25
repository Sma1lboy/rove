import { alternates } from "@/lib/i18n"
import type { Metadata } from "next"

export { default } from "../../showcase/page"

export const metadata: Metadata = {
  title: "整页示例",
  description: "用 Rove UI 拼出来的整页：对话、看板、设置、表单和仪表盘，有浅色深色和手机宽度。",
  alternates: alternates("zh", "/showcase"),
}
