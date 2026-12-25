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

On macOS, `bun run build` also compiles the native `libghostty` addon when Swift 6.0+ is installed; set `ROVE_DESKTOP_URL` to attach `bun run start` to an existing local bridge.
