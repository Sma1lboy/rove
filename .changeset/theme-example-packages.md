---
"@sma1lboy/rove": patch
---

[web] Four more theme packages to copy from `docs/examples/themes/`: `zen` (sessions as plain lines of type), `receipt` (the selected session printed as a receipt, one line per commit), `subway` (the branch drawn as a subway line, a station per commit) and `swimlane` (one time lane per session). A theme package's right-panel component now also gets the branch's commits and the session list, and a custom session row can open the row's menu. Fixed: a package component that imported React hooks together with `React` itself failed as soon as it drew, and a component that imported another file of its package failed to load when the themes directory sat behind a symlink, with only "Bundle failed" as the reason.
