import type { ThemeJson } from "./theme-data"

import claude from "./claude.json" with { type: "json" }
import conductor from "./conductor.json" with { type: "json" }
import flexoki from "./flexoki.json" with { type: "json" }
import skylight from "./skylight.json" with { type: "json" }
import tokyonight from "./tokyonight.json" with { type: "json" }

export const BUNDLED_THEME_JSONS: Record<string, ThemeJson> = {
  claude: claude as ThemeJson,
  conductor: conductor as ThemeJson,
  flexoki: flexoki as ThemeJson,
  skylight: skylight as ThemeJson,
  tokyonight: tokyonight as ThemeJson,
}
