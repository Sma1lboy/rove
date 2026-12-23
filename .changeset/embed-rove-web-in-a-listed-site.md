---
"@sma1lboy/rove": patch
---

[web] You can show Rove inside another site's page: start `rove --web --frame-ancestors https://app.example.com`, or list the sites as `frameAncestors` in `bridge/config.json`. Without it, no site can embed Rove, as before. List only a site you trust and where nobody else can publish, because Rove runs commands on your computer.
