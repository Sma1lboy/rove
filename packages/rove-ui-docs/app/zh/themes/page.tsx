import { SITE } from "@/lib/links"
import type { Metadata } from "next"

export { default } from "../../themes/page"

export const metadata: Metadata = {
  title: "主题",
  description: "改圆角、底色和强调色，所有 Rove UI 组件跟着变，调好了把 CSS 变量复制走。",
  alternates: { canonical: `${SITE}/zh/themes` },
}
