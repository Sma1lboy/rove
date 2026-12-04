# Build the desktop app from source

Run `bun install` at the repository root first, then:

```sh
cd packages/rove-desktop
bun run build      # bundle the main process
bun run start      # build and launch
bun run dist       # macOS .app + dmg under release/
bun run dist:linux # Linux AppImage
bun run dist:win   # Windows NSIS installer
```

Self-packaged macOS builds are ad-hoc signed. If macOS quarantines one, right-click and choose **Open**, or run:

```sh
xattr -d com.apple.quarantine /Applications/Rove.app
```

## Native terminal preview on macOS

On macOS 14+ with Xcode 26 and Swift 6.2+, preview the WebKit + libghostty shell from a checkout:

```sh
bun run build
bun --filter @sma1lboy/rove-desktop native:preview
```

Set `ROVE_DESKTOP_URL` to attach to an existing local bridge. Packaged downloads remain Electron builds.
