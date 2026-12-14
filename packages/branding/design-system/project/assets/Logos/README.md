# Logos

- `rove-icon.png`: the app icon (512×512), a capital R cut into eight equal horizontal bars, paper-white on ink (`#0E1116`). Use it for the PWA and app tiles. It is a flat raster, so it does not follow the theme.
- `rove-icon-maskable.png`: the same mark with a safe-zone margin, for maskable (Android adaptive) icons.

The SVG masters are in `packages/branding/assets/rove-stripe/`: the striped wordmark in ink, paper and signal orange (`#FF5A1F`), the dynamic wordmark with bars trailing in from the left, and the icon in four grounds plus a solid R. The PNG icons across the repo are exported from `icon.svg` there.

Where each one goes:

- Striped wordmark: rove.run's header, the share card, the README banner, and the TUI welcome screen (drawn in half-block characters). Never narrower than 120 px on screen, and never orange on a paper ground.
- Dynamic wordmark: splash screens, video intros and a site's first screen only.
- Striped R icon: every app and site icon of 48 px and up: Rove Desktop, the iPhone and Android apps, the PWA, apple-touch icons, the TUI harness and the share card on ui.rove.run.
- Browser-tab favicons and marks under 32 px (rove-web, rove.run, docs.rove.run, ui.rove.run and its nav, the harness `.ico`) use the solid R, `icon-solid.svg`: eight bars do not survive below 32 px. The Android notification icon is the same R as a one-colour silhouette. The bracketed R in `packages/branding/assets/rove-logo/` is no longer used.

Inside the product UI the wordmark stays `[ rove ]` as live text (see Wordmark).
