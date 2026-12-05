---
name: app-release
description: Ship the native apps: the iPhone app (packages/rove-ios) to TestFlight and the App Store, and Rove Desktop (packages/rove-desktop) installers to the rolling `desktop` GitHub release. Covers building and uploading, App Store Connect via its API (screenshots, review, beta, testers), what only the web UI can do, and the traps hit on the 1.0 launch. Use for "发 iOS", "传 TestFlight", "提审", "加 tester", "App Store 截图", "发 desktop", "出 dmg", "notarize". Not for the npm CLI; that is the `release` skill.
---

# Ship the apps

Two products, two pipelines, neither touches npm. The `rove` CLI release is the `release` skill.

## iPhone app (`run.rove.app`, App Store app id 6840226486, team 68562FABX7)

Listing copy, privacy answers, age rating and review notes live in `packages/rove-ios/docs/APP_STORE.md` and `REVIEW_NOTES.md`. Edit those first and paste from them; they are the record of what was submitted.

The API key is in `~/.zshenv` (`ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_PATH`), so `source ~/.zshenv` in any shell that runs these.

### Build and upload

```sh
cd packages/rove-ios
scripts/upload.sh 2026120301          # build number: date + 2-digit counter, always higher than the last
bun scripts/asc.ts status
```

Commit the `project.yml` build-number change with the change it ships.

### TestFlight

- `bun scripts/asc.ts beta <build> "what's new"` adds the build to the external group `Testers` and submits it for beta review. `bun scripts/asc.ts tester <email>` invites someone.
- One external beta review at a time per app, across versions. Wait until `status` shows the earlier build `IN_BETA_TESTING`, then submit. Once a version has passed beta review, later builds of it usually go straight to testing.

### App Store

- `bun scripts/asc.ts submit <build>` attaches the build and submits for App Review. On a 409 it prints Apple's `associatedErrors`, which name what is missing.
- A new version (1.1, …) must exist in App Store Connect first, and `MARKETING_VERSION` in `project.yml` must equal it.
- The first version has no "What's New" field; every later one requires it (copy in APP_STORE.md).
- Web UI only, no API: **App Privacy** (answered "Data Not Collected"). Use the owner's Chrome through the chrome MCP; ask them for the 2FA code.

### Traps

- **iPhone-only is set on the target.** xcodegen's target default overrides the project-level `TARGETED_DEVICE_FAMILY`, so it is `"1"` under the target in `project.yml`. A universal build makes Apple demand iPad screenshots, and once released the device family can only grow.
- **China mainland is excluded** from availability: it needs a generative-AI filing and ICP. Adding it back makes the review submission fail on App Compliance forms.
- **App Groups are set up in the developer portal by hand.** The ASC API has no App Group endpoint, and API-key signing fails with "Authentication failed" when a group is missing. A new group or a new extension bundle ID means a visit to developer.apple.com (Identifiers) first.
- Age rating questions change: a 409 like "socialMedia required" means a new field to answer, not a wrong answer.

### Screenshots

Required size is 6.9" (`APP_IPHONE_67`, 1320×2868), en-US and zh-Hans.

1. Raw captures: boot the iPhone 17 Pro Max simulator, then run in two shells
   ```sh
   SHOT_DIR=<dir> SIM=<udid> scripts/shot-watcher.sh
   TEST_RUNNER_ROVE_SHOT_DIR=<dir> xcodebuild test -project RoveMobile.xcodeproj -scheme RoveMobile \
     -destination "id=<udid>" -only-testing:RoveMobileUITests/AppStoreShotsTests
   ```
   Both locales use the same captures; only the titles differ.
2. The store images frame those captures on a dark panoramic background with a one-line title per page (Playwright at 3×, sliced into 1320×2868 tiles). Review rounds go through brand-studio-share series `rove-ios-appstore-shots`; reuse it.
3. `bun scripts/asc.ts shots <en dir> <zh dir>` replaces both sets on the editable version.

## Rove Desktop

Steps: `docs/DESKTOP.md`. Windows and Linux publish on merge; macOS is a manual `gh workflow run desktop-mac.yml` from `main`. The dmg names are linked from rove.run; renaming them breaks those links.
