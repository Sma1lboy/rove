import { alternates } from "@/lib/i18n"
import type { Metadata } from "next"

export { default } from "../page"

export const metadata: Metadata = {
  title: { absolute: "Rove UI：你的第一套 ADE 界面组件" },
  description: "Rove 网页端在用的那套组件源码，用 shadcn CLI 装进你的项目。",
  alternates: alternates("zh", "/"),
}
