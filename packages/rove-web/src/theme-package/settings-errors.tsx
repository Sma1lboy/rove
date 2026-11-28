/**
 * Under Settings → Appearance → Theme: what a theme package adds, the active theme's last load or
 * render error (with the way back to the default), and every theme in the folder that did not load.
 */

import { t, useLocale } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { Button } from "../ui/button.tsx"
import { SETTINGS_NOTE } from "../ui/settings.ts"
import { TP_ERROR_BOX, TP_ERROR_STACK } from "../ui/theme-package.ts"
import { switchToDefaultTheme, useThemePackages } from "./runtime.ts"

export function ThemePackageNotes({ model }: { readonly model: AppModel }) {
  useLocale()
  const state = useThemePackages()
  const latestError = state.runtimeErrors[state.runtimeErrors.length - 1] ?? null

  return (
    <>
      {state.packs.length > 0 && <p className={`${SETTINGS_NOTE} m-0`}>{t("settings.appearance.themePackageNote")}</p>}

      {latestError && (
        <div className={TP_ERROR_BOX} data-theme-package-last-error>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-error">
              {t("settings.appearance.themeLastError", { theme: latestError.packId })}
              {latestError.slot ? ` · ${latestError.slot}` : ""}
              {latestError.file ? ` (${latestError.file})` : ""}
            </span>
            <Button variant="action" onClick={() => void switchToDefaultTheme(model.client)}>
              {t("settings.appearance.themeSwitchDefault")}
            </Button>
          </div>
          <p className="m-0 text-ink">{latestError.message}</p>
          {latestError.stack && <pre className={TP_ERROR_STACK}>{latestError.stack}</pre>}
        </div>
      )}

      {state.loadErrors.length > 0 && (
        <div className="flex flex-col gap-1.5" data-theme-package-load-errors>
          <span className={SETTINGS_NOTE}>{t("settings.appearance.themeInvalidHeading")}</span>
          {state.loadErrors.map((err) => (
            <div key={err.id} className={TP_ERROR_BOX}>
              <span className="font-semibold text-error">
                {err.id} · {err.file}
                {err.slot ? ` (${err.slot})` : ""}
              </span>
              {err.issues && err.issues.length > 0 ? (
                <ul className="m-0 list-disc pl-4 text-ink">
                  {err.issues.map((issue) => (
                    <li key={`${issue.path}:${issue.message}`}>
                      {issue.path ? `${issue.path}: ` : ""}
                      {issue.message}
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="text-ink">{err.message}</span>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  )
}
