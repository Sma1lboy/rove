import { type TuiCatalog, type WebCatalog, en, tuiEn } from "./en.ts"
import { tuiBaseEn } from "./tui-base.ts"
import { tuiZh, zh } from "./zh.ts"

export interface SeededCatalogs {
  readonly en: WebCatalog
  readonly zh: WebCatalog
  readonly tuiEn: TuiCatalog
  readonly tuiZh: TuiCatalog
}

export function seedCatalogs(): SeededCatalogs | null {
  return { en, zh, tuiEn: { ...tuiBaseEn, ...tuiEn }, tuiZh }
}
