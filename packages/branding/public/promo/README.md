# promo-surfaces shots

`docs/assets/brand/promo-surfaces.jpg` is built from three shots of one hero fixture (`docs/HARNESS.md`), rendered with `bun run still:surfaces`.

- `surfaces-desktop.png`, `surfaces-phone.png`: `bun e2e/hero-surfaces.ts` in `packages/rove-harness`.
- `surfaces-tui.png`: a real Ghostty window, because the harness's xterm.js draws other glyphs and weights than a terminal does.

Taking the Ghostty shot (macOS):

1. In the fixture's `state.json`, set `"transparentBackground": false`, so the TUI paints the claude theme instead of the terminal's own background.
2. Write a Ghostty config that loads your own and overrides the window:

   ```
   config-file = ~/.config/ghostty/config
   window-save-state = never
   auto-update = off
   background-opacity = 1
   background = 141413
   font-size = 15
   adjust-cell-height = 25%
   command = /path/to/run.sh
   ```

   `run.sh` runs `heroPtyCommand()` from `hero-env.ts` in `packages/rove`. Put the command in the config, not after `-e`: `-e` asks for permission on every launch.
3. `open -na /Applications/Ghostty.app --args --config-default-files=false --config-file=<that file>`. It opens extra tabs; kill all but the first tab's process. It also ignores `window-width`, so size the window to 1160×860 points from outside (`cua-driver call set_window_frame`).
4. `screencapture -x -o -l <window id>`, then crop from the first to the last pixel row that is `#141413` at two thirds of the width. That drops the grey title bar macOS draws on a window without focus, and the leftover row under the last cell; the still draws its own title bar, split at the sidebar's edge.
