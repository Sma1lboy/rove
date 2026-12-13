---
"@sma1lboy/rove": patch
---

[cli] Installing Rove takes about 7 MB less disk: the code-highlighting runtime is bundled in, so npm no longer pulls the whole `web-tree-sitter` package with its debug builds and sources, and the CLI's JavaScript is minified further.
