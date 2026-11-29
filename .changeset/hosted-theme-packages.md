---
"@sma1lboy/rove": patch
---

[web][cli] The six example theme packages are hosted on rove.run and install like the plain themes there. In the web client, Settings → Appearance → Theme lists them with the other rove.run themes, tagged `pkg`: point at one to preview its colours, click to install it and switch to it. From a shell, `rove theme add https://rove.run/themes/zen.package.json` installs one; the file is a package bundle, a theme package as one JSON document, which `rove theme add` also takes from any other URL or a local file. A bundle is checked before anything is written (every file must sit under `components/`), and a package no longer installs over a plain theme of the same name without `--force`. rove.run/themes shows the packages with a screenshot each.
